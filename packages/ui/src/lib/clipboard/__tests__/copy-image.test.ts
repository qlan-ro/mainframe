// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyImageToClipboard } from '../copy-image';
import { canCopyImage } from '../image-source';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_BYTE_LENGTH = 70;
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
const REENCODED = new Blob(['fake-png-bytes'], { type: 'image/png' });

class FakeClipboardItem {
  constructor(readonly values: Record<string, Blob | Promise<Blob>>) {}
}

// Like the browser, `write` settles with the item's PNG, so a failed re-encode reaches the caller.
const write = vi.fn<(items: FakeClipboardItem[]) => Promise<void>>();
const copiedBlob = () => Promise.resolve(write.mock.calls[0]![0][0]!.values['image/png']!);
const drawImage = vi.fn();
let decode: ReturnType<typeof vi.fn>;

beforeEach(() => {
  write.mockReset().mockImplementation(async ([item]) => void (await item!.values['image/png']));
  drawImage.mockReset();
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
  vi.stubGlobal('navigator', { clipboard: { write } });
  decode = vi.fn().mockResolvedValue(undefined);
  HTMLImageElement.prototype.decode = decode as () => Promise<void>;
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(2);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(1);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(REENCODED));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
});

it('writes a PNG’s own bytes inside the click', async () => {
  const outcome = copyImageToClipboard(PNG);
  // WebKit only allows the write while the click is being handled.
  expect(write).toHaveBeenCalledTimes(1);
  await expect(outcome).resolves.toEqual({ ok: true });

  const blob = await copiedBlob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(blob.type).toBe('image/png');
  expect(bytes).toHaveLength(PNG_BYTE_LENGTH);
  expect([...bytes.slice(0, 8)]).toEqual(PNG_SIGNATURE);
  expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
});

it('re-encodes another format as PNG through a canvas, still inside the click', async () => {
  const outcome = copyImageToClipboard(JPEG);
  expect(write).toHaveBeenCalledTimes(1);
  await expect(outcome).resolves.toEqual({ ok: true });
  expect(await copiedBlob()).toBe(REENCODED);
  expect((decode.mock.contexts[0] as HTMLImageElement).src).toBe(JPEG);
  expect(drawImage).toHaveBeenCalledTimes(1);
});

it.each<[string, string, () => void, string, number]>([
  ['a malformed PNG', 'data:image/png;base64,!!!', () => {}, 'That image could not be decoded.', 0],
  ['an undecodable image', JPEG, () => decode.mockRejectedValue(new Error('decode failed')), 'decode failed', 1],
  [
    'a canvas without a 2D context',
    JPEG,
    () => vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null),
    'This browser has no 2D canvas context.',
    1,
  ],
  [
    'a canvas that yields no blob',
    JPEG,
    () => vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((done) => done(null)),
    'The image could not be re-encoded as PNG.',
    1,
  ],
  ['a refusal without an Error', PNG, () => write.mockRejectedValue('nope'), 'The clipboard refused the image.', 1],
])('reports and logs %s', async (_name, src, breakIt, message, writes) => {
  breakIt();
  await expect(copyImageToClipboard(src)).resolves.toEqual({ ok: false, message });
  expect(write).toHaveBeenCalledTimes(writes);
  expect(console.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('[copy-image]'), expect.anything());
});

it.each([
  [PNG, true],
  [JPEG, true],
  ['http://example.com/image.png', false],
  ['https://example.com/image.png', false],
  ['file:///Users/x/image.png', false],
  ['blob:https://example.com/1234-uuid', false],
  ['asset://localhost/image.png', false],
  ['data:text/plain;base64,aGVsbG8=', false],
  ['data:image/svg+xml,<svg/>', false],
  ['', false],
])('offers to copy "%s": %s', (src, copyable) => {
  expect(canCopyImage(src)).toBe(copyable);
});

it('offers nothing on a host that cannot write images', () => {
  vi.stubGlobal('navigator', { clipboard: {} });
  expect(canCopyImage(PNG)).toBe(false);
  vi.stubGlobal('navigator', { clipboard: { write } });
  vi.stubGlobal('ClipboardItem', undefined);
  expect(canCopyImage(PNG)).toBe(false);
});
