/** Bookmarks (tags, favorites, duplicates, HTML import and export), history filters and download helpers. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../src/main/db/database';
import { BookmarkManager, BOOKMARKS_BAR_ID, OTHER_BOOKMARKS_ID } from '../../src/main/managers/bookmark-manager';
import { decodeEntities, duplicateKey, importableUrl, normalizeTags, parseBookmarksHtml } from '../../src/shared/bookmark-html';
import { downloadStatusText, formatDuration, isExecutableFile, isInsecureDownload, secondsLeft } from '../../src/shared/downloads';
import { groupBySite, rangeBounds } from '../../src/shared/history';
import { uniquePath } from '../../src/main/managers/download-manager';
import { isChannelAllowed } from '../../src/main/ipc';

const CHROME_EXPORT = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://developer.mozilla.org/" ADD_DATE="1700000001" ICON="data:image/png;base64,AAA">MDN &amp; docs</A>
        <DT><H3>Dev</H3>
        <DL><p>
            <DT><A HREF="https://react.dev/" TAGS="React, JS">React</A>
            <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
            <DT><A HREF="file:///etc/passwd">Local</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://example.org/a?b=1&amp;c=2">Ex <b>bold</b> &#8212; dash</A>
</DL><p>`;

describe('bookmark files', () => {
  it('reads a Chrome-style export, keeping folders and only web addresses', () => {
    const { items, skipped, truncated } = parseBookmarksHtml(CHROME_EXPORT);
    expect(truncated).toBe(false);
    expect(skipped).toBe(2);
    expect(items.map((i) => i.title)).toEqual(['Bookmarks bar', 'Ex bold — dash']);
    const bar = items[0]!;
    expect(bar.children.map((c) => c.title)).toEqual(['MDN & docs', 'Dev']);
    expect(bar.children[0]).toMatchObject({ url: 'https://developer.mozilla.org/', addedAt: 1700000001000 });
    expect(bar.children[1]!.children).toEqual([expect.objectContaining({ title: 'React', url: 'https://react.dev/', tags: ['react', 'js'] })]);
    expect(items[1]!.url).toBe('https://example.org/a?b=1&c=2');
  });

  it('cleans tags and addresses', () => {
    expect(normalizeTags(' Work ,work, Read  later,,')).toEqual(['work', 'read later']);
    expect(importableUrl('data:text/html,hi')).toBeNull();
    expect(importableUrl('aether://settings/')).toBeNull();
    expect(importableUrl('http://x.test/')).toBe('http://x.test/');
    expect(decodeEntities('&lt;b&gt; &#x41; &#0; &unknown;')).toBe('<b> A &#0; &unknown;');
    expect(duplicateKey('https://a.test/page/#top')).toBe(duplicateKey('https://a.test/page'));
    expect(duplicateKey('https://a.test/')).toBe('https://a.test/');
  });
});

describe('bookmark library', () => {
  let db: AppDatabase;
  beforeEach(() => {
    db = new AppDatabase(':memory:');
  });
  afterEach(() => db.close());

  it('keeps tags and favorites, and lists tags by use', () => {
    const b = new BookmarkManager(db);
    const id = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'MDN', url: 'https://developer.mozilla.org/', type: 'bookmark' });
    b.update(id, { tags: ['Docs', 'web', 'docs'], favorite: true });
    b.add({ parentId: OTHER_BOOKMARKS_ID, title: 'X', url: 'https://x.test/', type: 'bookmark' });
    const other = b.add({ parentId: OTHER_BOOKMARKS_ID, title: 'Y', url: 'https://y.test/', type: 'bookmark' });
    b.update(other, { tags: ['web'] });
    expect(b.get(id)).toMatchObject({ tags: ['docs', 'web'], favorite: true });
    expect(b.tags()).toEqual([
      { tag: 'web', count: 2 },
      { tag: 'docs', count: 1 },
    ]);
    // Another profile sees none of them.
    expect(b.tags('work')).toEqual([]);
    // Folders take no tags or favorite.
    const folder = b.add({ parentId: OTHER_BOOKMARKS_ID, title: 'F', url: null, type: 'folder' });
    b.update(folder, { tags: ['x'], favorite: true });
    expect(b.get(folder)).toMatchObject({ tags: [], favorite: false });
  });

  it('removes duplicates, keeping the oldest with everyone’s tags', () => {
    const b = new BookmarkManager(db);
    const first = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'A', url: 'https://a.test/page', type: 'bookmark' });
    db.run('UPDATE bookmarks SET created_at = 1 WHERE id = ?', first);
    const second = b.add({ parentId: OTHER_BOOKMARKS_ID, title: 'A again', url: 'https://a.test/page#intro', type: 'bookmark' });
    b.update(second, { tags: ['keep'], favorite: true });
    b.add({ parentId: OTHER_BOOKMARKS_ID, title: 'B', url: 'https://b.test/', type: 'bookmark' });
    expect(b.duplicates()).toHaveLength(1);
    expect(b.removeDuplicates()).toBe(1);
    expect(b.get(second)).toBeNull();
    expect(b.get(first)).toMatchObject({ tags: ['keep'], favorite: true });
    expect(b.duplicates()).toEqual([]);
  });

  it('imports into a new folder and exports a file other browsers read', () => {
    const b = new BookmarkManager(db);
    b.add({ parentId: BOOKMARKS_BAR_ID, title: 'Mine', url: 'https://mine.test/', type: 'bookmark' });
    const { folderId, added } = b.importItems(parseBookmarksHtml(CHROME_EXPORT).items, 'Imported', 'default');
    expect(added).toBe(3);
    expect(b.get(folderId)).toMatchObject({ parentId: OTHER_BOOKMARKS_ID, title: 'Imported', type: 'folder' });
    // Nothing that was already there moved.
    expect(b.findByUrl('https://mine.test/')?.parentId).toBe(BOOKMARKS_BAR_ID);
    expect(b.findByUrl('https://react.dev/')?.tags).toEqual(['react', 'js']);

    const html = b.exportHtml();
    expect(html).toContain('<DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>');
    expect(html).toContain('TAGS="react,js"');
    expect(html).toContain('MDN &amp; docs');
    // Read back: the same bookmarks come out.
    const again = parseBookmarksHtml(html);
    const urls: string[] = [];
    const walk = (list: typeof again.items) => list.forEach((i) => (i.url ? urls.push(i.url) : walk(i.children)));
    walk(again.items);
    expect(urls.sort()).toEqual(['https://developer.mozilla.org/', 'https://example.org/a?b=1&c=2', 'https://mine.test/', 'https://react.dev/']);
  });

  it('keeps import and export to the bookmarks page', () => {
    for (const channel of ['bookmarks:importHtml', 'bookmarks:exportHtml', 'bookmarks:removeDuplicates'] as const) {
      expect(isChannelAllowed('internal', channel, 'bookmarks')).toBe(true);
      expect(isChannelAllowed('internal', channel, 'newtab')).toBe(false);
      expect(isChannelAllowed('panel', channel)).toBe(false);
    }
  });
});

describe('history filters', () => {
  const now = new Date('2026-12-17T15:00:00').getTime();
  it('turns a choice into date bounds', () => {
    const today = new Date('2026-12-17T00:00:00').getTime();
    expect(rangeBounds('today', { from: '', to: '' }, now)).toEqual({ from: today, to: null });
    expect(rangeBounds('yesterday', { from: '', to: '' }, now)).toEqual({ from: today - 86_400_000, to: today - 1 });
    expect(rangeBounds('week', { from: '', to: '' }, now).from).toBe(new Date('2026-12-11T00:00:00').getTime());
    expect(rangeBounds('custom', { from: '2026-12-01', to: '2026-12-02' }, now)).toEqual({
      from: new Date('2026-12-01T00:00:00').getTime(),
      to: new Date('2026-12-03T00:00:00').getTime() - 1,
    });
    expect(rangeBounds('custom', { from: '', to: 'nope' }, now)).toEqual({ from: null, to: null });
    expect(rangeBounds('all', { from: '', to: '' }, now)).toEqual({ from: null, to: null });
  });

  it('groups a day’s visits by site', () => {
    const t = Date.now();
    const rows = groupBySite([
      { id: 1, url: 'https://a.test/1', title: '1', visitedAt: t, visitCount: 1 },
      { id: 2, url: 'https://b.test/', title: 'b', visitedAt: t - 1, visitCount: 1 },
      { id: 3, url: 'https://a.test/2', title: '2', visitedAt: t - 2, visitCount: 1 },
    ]);
    expect(rows.map((r) => [r.host, r.entries.map((e) => e.id)])).toEqual([
      ['a.test', [1, 3]],
      ['b.test', [2]],
    ]);
  });
});

describe('downloads', () => {
  it('spots files that can run programs', () => {
    for (const name of ['setup.exe', 'SETUP.EXE', 'install.msi', 'run.sh', 'App.dmg', 'tool.ps1', 'x.exe.', 'pkg.AppImage']) expect(isExecutableFile(name), name).toBe(true);
    for (const name of ['photo.jpg', 'report.pdf', 'archive.zip', 'exe', 'notes.txt']) expect(isExecutableFile(name), name).toBe(false);
  });

  it('marks plain http from other computers', () => {
    expect(isInsecureDownload('http://example.com/a.zip')).toBe(true);
    expect(isInsecureDownload('https://example.com/a.zip')).toBe(false);
    expect(isInsecureDownload('http://127.0.0.1:8080/a.zip')).toBe(false);
    expect(isInsecureDownload('http://192.168.1.5/a.zip')).toBe(false);
  });

  it('shows time left only when it can be estimated', () => {
    expect(secondsLeft(1000, 500, 100)).toBe(5);
    expect(secondsLeft(0, 500, 100)).toBeNull();
    expect(secondsLeft(1000, 500, 0)).toBeNull();
    expect(formatDuration(5)).toBe('5 s');
    expect(formatDuration(125)).toBe('2 min 5 s');
    expect(formatDuration(3720)).toBe('1 h 2 min');
    expect(downloadStatusText({ status: 'progressing', receivedBytes: 1024, totalBytes: 2048, speed: 512 })).toBe('1.0 KB of 2.0 KB · 512 B/s · 2 s left');
  });

  it('names a file that already exists with a number', () => {
    const taken = new Set(['/d/a.zip', '/d/a (1).zip']);
    expect(uniquePath('/d', 'a.zip', (p) => taken.has(p))).toBe('/d/a (2).zip');
  });
});
