import { describe, it, expect } from 'vitest';
import { normalizePreviewUrl } from '../normalize-url';

describe('normalizePreviewUrl', () => {
  it('prepends http:// to a bare host:port/path', () => {
    expect(normalizePreviewUrl('localhost:3000/x')).toBe('http://localhost:3000/x');
  });

  it('leaves an http URL unchanged (normalized form)', () => {
    expect(normalizePreviewUrl('http://localhost:3000/a')).toBe('http://localhost:3000/a');
  });

  it('trims surrounding whitespace before parsing', () => {
    expect(normalizePreviewUrl('  localhost:3000  ')).toBe('http://localhost:3000/');
  });

  it('returns null for unparseable input', () => {
    expect(normalizePreviewUrl('http://')).toBeNull();
    expect(normalizePreviewUrl('::::')).toBeNull();
  });

  it('rejects a javascript: URL', () => {
    expect(normalizePreviewUrl('javascript://x')).toBeNull();
  });

  it('rejects a data: URL', () => {
    expect(normalizePreviewUrl('data:text/html,x')).toBeNull();
  });
});
