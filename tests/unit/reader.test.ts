import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../src/main/db/database';
import { ReaderManager } from '../../src/main/reader-manager';
import { isChannelAllowed } from '../../src/main/ipc';
import { articleText, cleanNodes, countWords, nodeText } from '../../src/shared/reader';
import { readerScript } from '../../src/main/reader-extract';

describe('reader article structure', () => {
  it('builds an extraction script that parses', () => {
    // A syntax error would only show up in the page as a failed script.
    expect(() => new Function(readerScript())).not.toThrow();
    expect(readerScript()).toContain('Licensed under the Apache License');
  });

  it('keeps only allowed tags, safe links and images, and unwraps the rest', () => {
    const { content } = cleanNodes([
      { t: 'p', c: ['Hello ', { t: 'strong', c: ['world'] }, { t: 'script', c: ['alert(1)'] }] },
      { t: 'a', href: 'javascript:alert(1)', c: ['bad link'] },
      { t: 'a', href: 'https://example.com/x', c: ['good link'] },
      { t: 'img', src: 'data:image/png;base64,AAAA', alt: 'chart' },
      { t: 'img', src: 'https://example.com/i.png', alt: 'photo' },
      { t: 'iframe', c: ['framed'] },
      { t: 'section', c: [{ t: 'p', c: ['inside a section'] }] },
      { t: 'p', onclick: 'x', style: 'color:red', c: ['styled'] },
      42,
      null,
      ['nested array is not a node'],
    ]);
    expect(content).toEqual([
      { t: 'p', c: ['Hello ', { t: 'strong', c: ['world'] }] },
      'bad link',
      { t: 'a', href: 'https://example.com/x', c: ['good link'] },
      '[chart]',
      { t: 'img', src: 'https://example.com/i.png', alt: 'photo' },
      { t: 'p', c: ['inside a section'] },
      { t: 'p', c: ['styled'] },
    ]);
  });

  it('gives headings unique anchors and lists them for the table of contents', () => {
    const { content, headings } = cleanNodes([
      { t: 'h2', c: ['Введение'] },
      { t: 'h2', c: ['Введение'] },
      { t: 'h3', c: [{ t: 'em', c: ['Details & notes'] }] },
      { t: 'h2', c: ['   '] },
    ]);
    expect(headings).toEqual([
      { id: 'h-введение', text: 'Введение', level: 2 },
      { id: 'h-введение-2', text: 'Введение', level: 2 },
      { id: 'h-details-notes', text: 'Details & notes', level: 3 },
    ]);
    expect(content).toHaveLength(3);
    expect((content[0] as { id: string }).id).toBe('h-введение');
  });

  it('stops at the size limits instead of growing without end', () => {
    let deep: unknown = 'bottom';
    for (let i = 0; i < 200; i++) deep = { t: 'em', c: [deep] };
    const { content } = cleanNodes([deep]);
    const depth = (n: unknown): number => (typeof n === 'object' && n && 'c' in n ? 1 + Math.max(0, ...((n as { c: unknown[] }).c.map(depth))) : 0);
    expect(depth(content[0])).toBeLessThanOrEqual(41);
    const many = cleanNodes(Array.from({ length: 50_000 }, () => 'x'));
    expect(many.content.length).toBe(30_000);
  });

  it('turns an article into plain text for the assistant and counts words', () => {
    const { content } = cleanNodes([
      { t: 'h2', c: ['Title'] },
      { t: 'p', c: ['First paragraph.'] },
      { t: 'ul', c: [{ t: 'li', c: ['one'] }, { t: 'li', c: ['two'] }] },
      { t: 'p', c: ['Line', { t: 'br' }, 'break'] },
    ]);
    expect(articleText(content)).toBe('Title\n\nFirst paragraph.\n\n- one\n\n- two\n\nLine\nbreak');
    expect(countWords(content)).toBe(7);
    expect(nodeText({ t: 'img', src: 'https://x/y.png', alt: 'cat' })).toBe('[cat]');
  });
});

describe('reader storage', () => {
  let db: AppDatabase;
  let reader: ReaderManager;
  const result = (title: string, extra: Record<string, unknown> = {}) => ({
    found: true,
    looksLikeArticle: true,
    noArchive: false,
    title,
    nodes: [{ t: 'h2', c: ['Intro'] }, { t: 'p', c: ['Some words to read here.'] }],
    ...extra,
  });
  beforeEach(() => {
    db = new AppDatabase(':memory:');
    reader = new ReaderManager(db);
  });
  afterEach(() => db.close());

  it('keeps opened articles in memory and saved ones per profile with notes', () => {
    const a = reader.add('default', 'https://example.com/a', result('Article A'))!;
    expect(a).toMatchObject({ title: 'Article A', saved: false, minutes: 1, words: 6 });
    expect(reader.list('default')).toEqual([]);
    reader.setNotes('default', a.id, 'remember this');
    reader.setSaved('default', a.id, true);
    expect(reader.list('default')).toMatchObject([{ id: a.id, title: 'Article A', hasNotes: true }]);
    // Another profile sees nothing.
    expect(reader.list('work')).toEqual([]);
    expect(reader.get('work', a.id)).toBeNull();
    // A fresh manager (after a restart) reads the saved copy back.
    const again = new ReaderManager(db).get('default', a.id)!;
    expect(again).toMatchObject({ title: 'Article A', saved: true, notes: 'remember this' });
    expect(again.headings).toEqual([{ id: 'h-intro', text: 'Intro', level: 2 }]);
    // Opening the same address again reuses the saved entry.
    expect(reader.add('default', 'https://example.com/a', result('Article A, updated'))!.id).toBe(a.id);
    expect(reader.list('default')[0]!.title).toBe('Article A, updated');
    reader.setSaved('default', a.id, false);
    expect(reader.list('default')).toEqual([]);
  });

  it('does not save pages that ask not to be archived, or empty results', () => {
    const a = reader.add('default', 'https://example.com/n', result('No archive', { noArchive: true }))!;
    expect(() => reader.setSaved('default', a.id, true)).toThrow(/not to keep copies/);
    expect(reader.add('default', 'https://example.com/e', { found: true, looksLikeArticle: false, noArchive: false, nodes: [] })).toBeNull();
    expect(reader.add('default', 'https://example.com/f', { found: false, looksLikeArticle: false, noArchive: false })).toBeNull();
  });

  it('lets only the reader page use saved articles', () => {
    expect(isChannelAllowed('internal', 'reader:list', 'reader')).toBe(true);
    expect(isChannelAllowed('internal', 'reader:get', 'reader')).toBe(true);
    expect(isChannelAllowed('internal', 'reader:list', 'history')).toBe(false);
    expect(isChannelAllowed('internal', 'reader:ask', 'newtab')).toBe(false);
    expect(isChannelAllowed('internal', 'reader:open', 'reader')).toBe(false);
  });
});
