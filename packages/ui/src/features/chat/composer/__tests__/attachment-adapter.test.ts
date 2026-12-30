// @vitest-environment jsdom
/** Files into pending tiles, pending tiles into complete ones, and those into the daemon's upload payload. */
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompleteAttachment, PendingAttachment } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { createAttachmentAdapter, fileOf, toCompleteAttachment, toUploadItems } from '../attachment-adapter';
import { firstScale, originalOf } from '../shrink-picture';

function attachment(name: string, content: CompleteAttachment['content']): CompleteAttachment {
  return { id: name, type: 'file', name, status: { type: 'complete' }, content };
}

const IMAGE = attachment('a.png', [{ type: 'image', image: 'data:image/png;base64,aGVsbG8=' }]);
// Anything but an image is stored as a text part carrying the data URL.
const PDF = attachment('b.pdf', [{ type: 'text', text: 'data:application/pdf;base64,JVBERi0=' }]);
const PDF_ITEM = { name: 'b.pdf', mediaType: 'application/pdf', data: 'JVBERi0=' };

describe('toUploadItems', () => {
  it.each([
    ['nothing attached', undefined, []],
    [
      'images and documents, in order',
      [IMAGE, PDF],
      [{ name: 'a.png', mediaType: 'image/png', data: 'aGVsbG8=' }, PDF_ITEM],
    ],
    [
      'the readable ones only',
      [attachment('empty.png', []), attachment('broken.png', [{ type: 'image', image: 'invalid' }]), PDF],
      [PDF_ITEM],
    ],
  ])('uploads %s', (_case, attachments, items) => {
    expect(toUploadItems(attachments)).toEqual(items);
  });
});

it('adds an attachment again from what was read, though its file on disk has changed', async () => {
  const file = new File(['x'], 'b.pdf', { type: 'application/pdf' });
  file.text = () => Promise.reject(new DOMException('changed on disk', 'NotReadableError'));
  const again = fileOf({ ...PDF, contentType: 'application/pdf', file })!;
  expect([again.name, again.type, await again.text()]).toEqual(['b.pdf', 'application/pdf', '%PDF-']);
  // Still being read: the file itself is all there is.
  expect(fileOf({ ...PDF, content: [], file })).toBe(file);
});

function fileOfSize(name: string, type: string, size: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('createAttachmentAdapter().add', () => {
  const LIMIT = 5 * 1024 * 1024;
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [
      'a document',
      fileOfSize('report.pdf', 'application/pdf', 8),
      'document',
      { type: 'text', text: expect.stringMatching(/^data:application\/pdf;base64,/) },
    ],
    [
      'an image at the limit',
      fileOfSize('max.png', 'image/png', LIMIT),
      'image',
      { type: 'image', image: expect.stringMatching(/^data:image\/png;base64,/) },
    ],
  ])('publishes the same tile before and after reading %s', async (_case, file, type, part) => {
    const read = createAttachmentAdapter().add({ file });

    const pending = (await read.next()).value as PendingAttachment;
    expect(pending).toMatchObject({ name: file.name, type, status: { type: 'running' } });
    expect(pending).not.toHaveProperty('content');
    expect((await read.next()).value).toMatchObject({
      id: pending.id,
      type,
      status: { type: 'requires-action' },
      content: [part],
    });
    expect((await read.next()).done).toBe(true);
    expect(mfToast.error).not.toHaveBeenCalled();
  });

  /** A 5120×2880 screenshot, in a browser whose canvas makes files of these sizes. */
  function largePicture(bytesOf: (type: string, width: number) => number) {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 5120;
        naturalHeight = 2880;
        onload?: () => void;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: () => {},
      drawImage: () => {},
    } as unknown as RenderingContext);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type) {
      const blob = new Blob([`${this.width}×${this.height}`], { type });
      Object.defineProperty(blob, 'size', { value: bytesOf(type!, this.width) });
      done(blob);
    });
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['as a PNG', () => LIMIT, 'shot.png', 'image/png', '2560×1440'],
    [
      'as a JPEG before it gets less sharp',
      (type: string) => (type === 'image/png' ? LIMIT + 1 : LIMIT),
      'shot.jpg',
      'image/jpeg',
      '2560×1440',
    ],
    ['smaller again', (_: string, width: number) => LIMIT * (width / 2048), 'shot.png', 'image/png', '2048×1152'],
  ])('makes a picture over the limit smaller: %s', async (_case, bytesOf, name, type, content) => {
    largePicture(bytesOf);
    const read = createAttachmentAdapter().add({ file: fileOfSize('shot.png', 'image/png', 8 * 1024 * 1024) });
    const { id } = (await read.next()).value as PendingAttachment;
    const added = (await read.next()).value as PendingAttachment;
    expect(added).toMatchObject({ id, name, contentType: type, status: { type: 'requires-action' } });
    expect(await added.file!.text()).toBe(content);
    const before = { width: 5120, height: 2880, bytes: 8 * 1024 * 1024 };
    expect(originalOf(added.file)).toEqual(before);
    // Set aside or moved, it still says so.
    expect(originalOf(fileOf(added))).toEqual(before);
    expect(mfToast.error).not.toHaveBeenCalled();
  });

  it('refuses a large file that is no picture before publishing a tile, and says so', async () => {
    const read = createAttachmentAdapter().add({ file: fileOfSize('huge.zip', 'application/zip', LIMIT + 1) });
    const message = '"huge.zip" is too large. Max file size is 5MB.';
    await expect(read.next()).rejects.toThrow(message);
    expect(mfToast.error).toHaveBeenCalledExactlyOnceWith(message);
  });

  it.each([
    [new DOMException('The file is no longer available', 'NotReadableError'), 'The file is no longer available'],
    [null, 'Couldn’t read the file'],
  ])('publishes a running tile before reporting a read error (%s)', async (error, message) => {
    const reader = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, 'error', { value: error });
      this.dispatchEvent(new ProgressEvent('error'));
    });
    try {
      const read = createAttachmentAdapter().add({ file: new File(['x'], 'unreadable.txt', { type: 'text/plain' }) });
      expect((await read.next()).value).toMatchObject({ status: { type: 'running' } });
      await expect(read.next()).rejects.toThrow(message);
    } finally {
      reader.mockRestore();
    }
  });
});

// A failed send re-adds the exact same files to the composer (todo #219).
it('toCompleteAttachment carries the File through the status flip, and adds no empty one', () => {
  const file = new File(['bytes'], 'shot.png', { type: 'image/png' });
  const pending = { ...IMAGE, status: { type: 'requires-action', reason: 'composer-send' } } as PendingAttachment;

  const complete = toCompleteAttachment({ ...pending, file });
  expect(complete.status).toEqual({ type: 'complete' });
  expect(complete.file).toBe(file);
  expect(toCompleteAttachment(pending)).not.toHaveProperty('file');
});

it('keeps a long page wide enough to read, within what a provider takes', () => {
  expect(1200 * firstScale(1200, 6000)).toBeCloseTo(1000);
  expect(20_000 * firstScale(1200, 20_000)).toBeCloseTo(8000);
});
