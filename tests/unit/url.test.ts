import { describe, expect, it } from 'vitest';
import { buildSearchUrl, displayUrl, hostOf, internalPageOf, isAllowedTabUrl, isLocalDevUrl, normalizeInput, NEW_TAB_URL } from '@shared/url';

describe('normalizeInput', () => {
  it('turns words into a search', () => {
    expect(normalizeInput('electron security')).toBe('https://www.google.com/search?q=electron%20security');
  });
  it('adds https to bare domains', () => {
    expect(normalizeInput('example.com')).toBe('https://example.com');
    expect(normalizeInput('example.com/path?q=1')).toBe('https://example.com/path?q=1');
  });
  it('uses http for local addresses', () => {
    expect(normalizeInput('localhost:3000')).toBe('http://localhost:3000');
    expect(normalizeInput('127.0.0.1:8080/app')).toMatch(/^http:\/\/127\.0\.0\.1:8080\/app/);
  });
  it('keeps full URLs', () => {
    expect(normalizeInput('https://github.com/x')).toBe('https://github.com/x');
    expect(normalizeInput('aether://settings/')).toBe('aether://settings/');
  });
  it('never navigates to script URLs', () => {
    expect(normalizeInput('javascript:alert(1)')).toContain('google.com/search');
    expect(normalizeInput('data:text/html,<script>1</script>')).toContain('google.com/search');
  });
  it('opens the new tab page for empty input', () => {
    expect(normalizeInput('   ')).toBe(NEW_TAB_URL);
  });
  it('honours the custom search template', () => {
    expect(buildSearchUrl('a b', 'custom', 'https://s.example/?q=%s')).toBe('https://s.example/?q=a%20b');
    // A template without %s falls back to the default engine.
    expect(buildSearchUrl('a', 'custom', 'https://s.example/')).toContain('google.com');
  });
});

describe('URL helpers', () => {
  it('only allows safe schemes in tabs', () => {
    expect(isAllowedTabUrl('https://a.com')).toBe(true);
    expect(isAllowedTabUrl('aether://newtab/')).toBe(true);
    expect(isAllowedTabUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedTabUrl('ms-settings:privacy')).toBe(false);
  });
  it('recognises internal pages', () => {
    expect(internalPageOf('aether://settings/#ai')).toBe('settings');
    expect(internalPageOf('aether://unknown/')).toBeNull();
    expect(internalPageOf('https://settings.com')).toBeNull();
  });
  it('detects local development servers', () => {
    expect(isLocalDevUrl('http://localhost:5173')).toBe(true);
    expect(isLocalDevUrl('http://127.0.0.1:3000')).toBe(true);
    expect(isLocalDevUrl('http://192.168.1.4:3000')).toBe(false);
    expect(isLocalDevUrl('https://example.com')).toBe(false);
  });
  it('formats addresses for display', () => {
    expect(hostOf('https://www.example.com/a')).toBe('example.com');
    expect(displayUrl('https://example.com/')).not.toContain('https://');
  });
});
