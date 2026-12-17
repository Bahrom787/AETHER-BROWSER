import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../src/main/db/database';
import { TabSetStore } from '../../src/main/tab-set-store';
import { SPACE_TEMPLATES, TAB_SET_LIMITS, cleanTabs, parseSpacesExport } from '../../src/shared/spaces';

let db: AppDatabase;
beforeEach(() => {
  db = new AppDatabase(':memory:');
});
afterEach(() => db.close());

describe('saved tab sets', () => {
  it('keeps only web and Aether addresses', () => {
    const tabs = cleanTabs([
      { url: 'https://a.com/x', title: 'A', pinned: true },
      { url: 'aether://settings/', title: 'Settings' },
      { url: 'file:///etc/passwd', title: 'File' },
      { url: 'javascript:alert(1)', title: 'JS' },
      { url: 'not a url' },
      null,
      'https://string.com',
    ]);
    expect(tabs).toEqual([
      { url: 'https://a.com/x', title: 'A', pinned: true },
      { url: 'aether://settings/', title: 'Settings', pinned: false },
    ]);
  });

  it('caps the number of tabs in a set', () => {
    const many = Array.from({ length: TAB_SET_LIMITS.tabs + 20 }, (_, i) => ({ url: `https://x.com/${i}` }));
    expect(cleanTabs(many)).toHaveLength(TAB_SET_LIMITS.tabs);
  });

  it('saves, searches, renames and deletes sets', () => {
    const store = new TabSetStore(db);
    const id = store.add({ profileId: 'default', name: 'Work', icon: 'briefcase', color: '#fff', themeId: null, tabs: [{ url: 'https://docs.example.com/', title: 'Quarterly plan', pinned: false }], archived: false });
    store.add({ profileId: 'p2', name: 'Home', icon: 'home', color: '#000', themeId: 'aurora', tabs: [], archived: true });
    expect(store.list()).toHaveLength(2);
    expect(store.list('quarterly').map((s) => s.id)).toEqual([id]);
    expect(store.list('home')[0]!.archived).toBe(true);
    store.rename(id, 'Office');
    expect(store.get(id)!.name).toBe('Office');
    store.delete(id);
    expect(store.get(id)).toBeNull();
  });
});

describe('spaces export', () => {
  it('rejects files that are not an export', () => {
    expect(() => parseSpacesExport('{')).toThrow(/not an Aether spaces export/);
    expect(() => parseSpacesExport('{"format":"other","spaces":[]}')).toThrow(/not an Aether spaces export/);
    expect(() => parseSpacesExport('{"format":"aether-spaces","version":9,"spaces":[]}')).toThrow(/newer version/);
  });

  it('keeps only the known fields and cleans them', () => {
    const json = JSON.stringify({
      format: 'aether-spaces',
      version: 1,
      exportedAt: '2026-12-17T00:00:00Z',
      spaces: [
        { name: '  Study  ', icon: 'education', color: 'red; background:url(x)', themeId: 'aurora', profileName: 'School', tabs: [{ url: 'https://a.com/' }, { url: 'file:///x' }], archived: true, cookies: 'secret' },
        'junk',
      ],
    });
    const spaces = parseSpacesExport(json);
    expect(spaces).toEqual([{ name: 'Study', icon: 'education', color: '#7c9cff', themeId: 'aurora', profileName: 'School', tabs: [{ url: 'https://a.com/', title: '', pinned: false }], archived: true }]);
    expect(JSON.stringify(spaces)).not.toContain('secret');
  });

  it('offers the six templates the browser lists', () => {
    expect(SPACE_TEMPLATES.map((t) => t.name)).toEqual(['Development', 'Study', 'Work', 'Reading', 'Projects', 'Personal']);
  });
});
