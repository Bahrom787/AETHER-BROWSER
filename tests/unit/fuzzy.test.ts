import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyMatch } from '@shared/fuzzy';

describe('fuzzy search', () => {
  it('matches characters in order', () => {
    expect(fuzzyMatch('nt', 'New tab')).not.toBeNull();
    expect(fuzzyMatch('tn', 'New tab')).toBeNull();
  });
  it('ranks word starts and prefixes first', () => {
    const items = ['Reopen closed tab', 'New tab', 'Next tab'];
    expect(fuzzyFilter(items, 'new tab', (s) => s)[0]).toBe('New tab');
  });
  it('returns everything for an empty query', () => {
    expect(fuzzyFilter(['a', 'b'], '', (s) => s)).toHaveLength(2);
  });
  it('is case insensitive', () => {
    expect(fuzzyMatch('SPLIT', 'Toggle split view')).not.toBeNull();
  });
});
