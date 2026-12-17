import { describe, expect, it } from 'vitest';
import { TAB_TEXT_LIMITS, findInText } from '../../src/shared/tab-search';

describe('search in the text of open tabs', () => {
  it('finds words regardless of case and counts them', () => {
    const hit = findInText('Release notes. The RELEASE is on Friday; release early.', 'release');
    expect(hit).toMatchObject({ count: 3, match: 'Release', before: '' });
    expect(hit!.after.startsWith(' notes.')).toBe(true);
  });

  it('cuts a short snippet around the first match', () => {
    const text = `${'a '.repeat(200)}needle${' b'.repeat(200)}`;
    const hit = findInText(text, 'needle', 10)!;
    expect(hit.before.startsWith('…')).toBe(true);
    expect(hit.after.endsWith('…')).toBe(true);
    expect(hit.before.length + hit.match.length + hit.after.length).toBeLessThan(40);
  });

  it('caps the count and ignores empty or missing words', () => {
    expect(findInText('x '.repeat(500), 'x')!.count).toBe(TAB_TEXT_LIMITS.maxCount);
    expect(findInText('anything', '   ')).toBeNull();
    expect(findInText('anything', 'nothing')).toBeNull();
  });

  it('squashes line breaks in the snippet', () => {
    expect(findInText('line one\n\n\nkey word\nline three', 'key')!.before).toBe('line one ');
  });
});
