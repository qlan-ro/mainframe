// @vitest-environment jsdom
/**
 * Behavior tests for toUploadItems and createAttachmentAdapter().add.
 *
 * Each test uses a concrete fixed input and asserts the exact output —
 * no logic from the implementation is re-derived here.
 *
 * Shapes under test (toUploadItems):
 *   - image content part  → { type:'image', image: '<data-url>' }
 *   - non-image (document/text) content part → { type:'text', text: '<data-url>' }
 *   - malformed / missing data-URL → attachment is skipped
 *   - empty attachments array / undefined → returns []
 *
 * Shapes under test (createAttachmentAdapter().add):
 *   - oversized file (>5 MB) → mfToast.error called once with exact message, add() throws same message
 *   - under-limit image file  → no toast, resolves to PendingAttachment with type:'image'
 *   - under-limit document file → no toast, resolves to PendingAttachment with type:'document'
 */

// ---------------------------------------------------------------------------
// mfToast mock — must be hoisted before any import that touches @/lib/toast
// ---------------------------------------------------------------------------

vi.mock('@/lib/toast', () => ({
  mfToast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PendingAttachment } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { toUploadItems, createAttachmentAdapter, toCompleteAttachment } from '../attachment-adapter';

// ---------------------------------------------------------------------------
// Helpers — build minimal CompleteAttachment-compatible objects
// ---------------------------------------------------------------------------

/** The function accepts AppendMessage['attachments'] which is CompleteAttachment[]. */
type TestAttachment = Parameters<typeof toUploadItems>[0];

function makeImage(name: string, mediaType: string, b64: string): NonNullable<TestAttachment>[number] {
  return {
    id: 'att-img',
    type: 'image',
    name,
    contentType: mediaType,
    status: { type: 'complete' },
    content: [{ type: 'image', image: `data:${mediaType};base64,${b64}` }],
  };
}

function makeDocument(name: string, mediaType: string, b64: string): NonNullable<TestAttachment>[number] {
  return {
    id: 'att-doc',
    type: 'document',
    name,
    contentType: mediaType,
    status: { type: 'complete' },
    // Non-image attachments are stored as text parts carrying the data-URL.
    content: [{ type: 'text', text: `data:${mediaType};base64,${b64}` }],
  };
}

// ---------------------------------------------------------------------------
// Empty / null input
// ---------------------------------------------------------------------------

describe('toUploadItems — empty / missing input', () => {
  it('returns [] for an empty array', () => {
    expect(toUploadItems([])).toEqual([]);
  });

  it('returns [] for undefined (nullish attachments field)', () => {
    expect(toUploadItems(undefined)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Image attachment
// ---------------------------------------------------------------------------

describe('toUploadItems — image attachment', () => {
  it('maps an image part to { name, mediaType, data } stripping the data: prefix', () => {
    const att = makeImage('photo.png', 'image/png', 'aGVsbG8=');
    expect(toUploadItems([att])).toEqual([{ name: 'photo.png', mediaType: 'image/png', data: 'aGVsbG8=' }]);
  });

  it('preserves the exact base64 payload without truncation', () => {
    const longB64 = 'AAAA'.repeat(100); // 400-char payload
    const att = makeImage('big.jpg', 'image/jpeg', longB64);
    const result = toUploadItems([att]);
    expect(result[0]!.data).toBe(longB64);
  });

  it('does NOT include sizeBytes or kind in the output', () => {
    const att = makeImage('icon.gif', 'image/gif', 'R0lGODlh');
    const [item] = toUploadItems([att]);
    expect(item).not.toHaveProperty('sizeBytes');
    expect(item).not.toHaveProperty('kind');
  });
});

// ---------------------------------------------------------------------------
// Non-image (document / text-part) attachment
// ---------------------------------------------------------------------------

describe('toUploadItems — document attachment stored as text part', () => {
  it('maps a text-part data-URL to { name, mediaType, data } correctly', () => {
    const att = makeDocument('notes.pdf', 'application/pdf', 'JVBERi0=');
    expect(toUploadItems([att])).toEqual([{ name: 'notes.pdf', mediaType: 'application/pdf', data: 'JVBERi0=' }]);
  });

  it('handles a plain-text MIME type stored as a text content part', () => {
    const att = makeDocument('readme.txt', 'text/plain', 'aGVsbG8gd29ybGQ=');
    expect(toUploadItems([att])).toEqual([{ name: 'readme.txt', mediaType: 'text/plain', data: 'aGVsbG8gd29ybGQ=' }]);
  });
});

// ---------------------------------------------------------------------------
// Multiple attachments — order preserved
// ---------------------------------------------------------------------------

describe('toUploadItems — multiple attachments', () => {
  it('maps each attachment in input order', () => {
    const img = makeImage('a.png', 'image/png', 'AAAA');
    const doc = makeDocument('b.pdf', 'application/pdf', 'BBBB');
    expect(toUploadItems([img, doc])).toEqual([
      { name: 'a.png', mediaType: 'image/png', data: 'AAAA' },
      { name: 'b.pdf', mediaType: 'application/pdf', data: 'BBBB' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Malformed / missing data-URL — attachment is skipped
// ---------------------------------------------------------------------------

describe('toUploadItems — malformed data-URL skipping', () => {
  it('skips an attachment whose content is absent (no content array)', () => {
    const att = {
      id: 'att-no-content',
      type: 'image' as const,
      name: 'ghost.png',
      contentType: 'image/png',
      status: { type: 'complete' as const },
      content: [] as NonNullable<TestAttachment>[number]['content'],
    };
    expect(toUploadItems([att])).toEqual([]);
  });

  it('skips an attachment whose image part has no base64 segment (no semicolon)', () => {
    const att = {
      id: 'att-bad',
      type: 'image' as const,
      name: 'broken.png',
      contentType: 'image/png',
      status: { type: 'complete' as const },
      content: [{ type: 'image' as const, image: 'not-a-data-url' }],
    };
    expect(toUploadItems([att])).toEqual([]);
  });

  it('skips a malformed entry but still processes valid ones after it', () => {
    const bad = {
      id: 'att-bad',
      type: 'image' as const,
      name: 'broken.png',
      contentType: 'image/png',
      status: { type: 'complete' as const },
      content: [{ type: 'image' as const, image: 'invalid' }],
    };
    const good = makeDocument('ok.pdf', 'application/pdf', 'T0s=');
    expect(toUploadItems([bad, good])).toEqual([{ name: 'ok.pdf', mediaType: 'application/pdf', data: 'T0s=' }]);
  });
});

// ---------------------------------------------------------------------------
// createAttachmentAdapter().add — oversized and under-limit file handling
// ---------------------------------------------------------------------------

describe('createAttachmentAdapter().add', () => {
  beforeEach(() => vi.clearAllMocks());

  it('publishes the same tile before and after the read', async () => {
    const file = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' });
    const read = createAttachmentAdapter().add({ file });
    const pending = await read.next();
    expect(pending.value).toMatchObject({ name: file.name, type: 'document', status: { type: 'running' } });
    expect(pending.value).not.toHaveProperty('content');
    expect((await read.next()).value).toMatchObject({
      id: pending.value?.id,
      status: { type: 'requires-action' },
      content: [{ type: 'text', text: expect.stringMatching(/^data:application\/pdf;base64,/) }],
    });
    expect((await read.next()).done).toBe(true);
  });

  it('rejects an oversized file before publishing a tile', async () => {
    const file = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 6 * 1024 * 1024 });
    const read = createAttachmentAdapter().add({ file });
    await expect(read.next()).rejects.toThrow('"huge.png" is too large. Max file size is 5MB.');
    expect(mfToast.error).toHaveBeenCalledOnce();
  });

  it.each([
    [new DOMException('The file is no longer available', 'NotReadableError'), 'The file is no longer available'],
    [null, 'Could not read the file'],
  ])('publishes a running tile before reporting a read error (%s)', async (error, message) => {
    const reader = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, 'error', { value: error });
      this.dispatchEvent(new ProgressEvent('error'));
    });
    try {
      const file = new File(['x'], 'unreadable.txt', { type: 'text/plain' });
      const read = createAttachmentAdapter().add({ file });
      expect((await read.next()).value).toMatchObject({ status: { type: 'running' } });
      await expect(read.next()).rejects.toThrow(message);
    } finally {
      reader.mockRestore();
    }
  });

  it('accepts a file at the 5 MB limit', async () => {
    const file = new File(['x'], 'boundary.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 5 * 1024 * 1024 });
    const read = createAttachmentAdapter().add({ file });
    await read.next();
    expect((await read.next()).value).toMatchObject({ type: 'image', status: { type: 'requires-action' } });
    expect(mfToast.error).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// toCompleteAttachment — the File survives the status flip (todo #219)
// ---------------------------------------------------------------------------

describe('toCompleteAttachment — carries the File through', () => {
  function makePending(file?: File): PendingAttachment {
    return {
      id: 'att-pending',
      type: 'image',
      name: 'shot.png',
      contentType: 'image/png',
      content: [{ type: 'image', image: 'data:image/png;base64,AAAA' }],
      status: { type: 'requires-action', reason: 'composer-send' },
      ...(file ? { file } : {}),
    } as PendingAttachment;
  }

  it('keeps the same File reference when flipping a pending attachment to complete', () => {
    const file = new File(['bytes'], 'shot.png', { type: 'image/png' });
    const complete = toCompleteAttachment(makePending(file));

    expect(complete.status).toEqual({ type: 'complete' });
    expect(complete.file).toBe(file);
  });

  it('omits `file` entirely when the pending attachment carries none', () => {
    const complete = toCompleteAttachment(makePending());

    expect(complete).not.toHaveProperty('file');
  });
});
