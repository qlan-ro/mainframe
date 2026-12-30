import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import {
  computeLineDiff,
  decodeDraftFile,
  encodeTextToBase64,
  formatByteSize,
  isStaleRevisionError,
} from '../draft-files';

describe('draft-files', () => {
  it('round-trips UTF-8 text including multibyte characters', () => {
    const source = '# Lansare 🚀\nBună ziua — café';
    const encoded = encodeTextToBase64(source);
    const decoded = decodeDraftFile('docs/launch.md', encoded);

    expect(decoded.isBinary).toBe(false);
    expect(decoded.previewKind).toBe('markdown');
    expect(decoded.text).toBe(source);
    expect(decoded.imageMime).toBeNull();
  });

  it.each([
    ['notes.md', 'markdown'],
    ['index.html', 'html'],
    ['page.htm', 'html'],
    ['logo.svg', 'text'],
    ['styles.css', 'text'],
    ['README', 'text'],
  ] as const)('classifies %s as %s', (path, expectedKind) => {
    const decoded = decodeDraftFile(path, encodeTextToBase64('hello'));
    expect(decoded.isBinary).toBe(false);
    expect(decoded.previewKind).toBe(expectedKind);
  });

  it('detects binary content by NUL byte, invalid UTF-8, or binary extension', () => {
    const nulBase64 = btoa('abc\0def');
    expect(decodeDraftFile('notes.txt', nulBase64)).toMatchObject({
      isBinary: true,
      previewKind: 'binary',
      text: null,
    });

    // 0xff 0xfe is invalid UTF-8
    const invalidUtf8 = btoa(String.fromCharCode(0xff, 0xfe, 0xfd));
    expect(decodeDraftFile('notes.txt', invalidUtf8)).toMatchObject({
      isBinary: true,
      previewKind: 'binary',
      text: null,
    });

    expect(decodeDraftFile('report.pdf', encodeTextToBase64('%PDF-1.7'))).toMatchObject({
      isBinary: true,
      previewKind: 'binary',
      text: null,
    });

    expect(decodeDraftFile('photo.png', encodeTextToBase64('fake-png-bytes'))).toMatchObject({
      isBinary: true,
      previewKind: 'image',
      imageMime: 'image/png',
      text: null,
    });

    expect(decodeDraftFile('broken.txt', '!!!not-base64!!!')).toMatchObject({
      isBinary: true,
      previewKind: 'binary',
      text: null,
    });
  });

  it('identifies stale draft revision conflicts', () => {
    expect(isStaleRevisionError(new ApiRequestError('stale', [], 409, 'stale_draft_revision'))).toBe(true);
    expect(isStaleRevisionError(new ApiRequestError('conflict', [], 409))).toBe(true);
    expect(isStaleRevisionError(new ApiRequestError('not found', [], 404))).toBe(false);
    expect(isStaleRevisionError(new Error('network error'))).toBe(false);
  });

  it('computes line diffs and formats byte sizes', () => {
    const diff = computeLineDiff('alpha\nbeta\n', 'alpha\ngamma\n');
    expect(diff).toEqual([
      { kind: 'same', text: 'alpha' },
      { kind: 'removed', text: 'beta' },
      { kind: 'added', text: 'gamma' },
    ]);

    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(2048)).toBe('2.0 KB');
    expect(formatByteSize(2 * 1024 * 1024)).toBe('2.00 MB');
  });
});
