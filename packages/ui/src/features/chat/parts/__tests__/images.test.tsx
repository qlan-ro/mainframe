/** An image opened full size: the single-image zoom, the gallery, and the menu that copies the bitmap. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { copyImageToClipboard, type CopyImageOutcome } from '@/lib/clipboard/copy-image';
import { mfToast } from '@/lib/toast';
import { MessagePathContextMenu } from '../../messages/MessagePathContextMenu';
import { ImageContextMenu } from '../ImageContextMenu';
import { ImageLightbox } from '../ImageLightbox';
import { ZoomableImage } from '../ZoomableImage';

vi.mock('@/lib/clipboard/copy-image', () => ({ copyImageToClipboard: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const REMOTE = 'https://example.com/photo.png';
const THREE = [{ src: 'a.png' }, { src: 'b.png' }, { src: 'c.png' }];

const byId = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(byId(id));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal('ClipboardItem', class {});
  Object.defineProperty(navigator, 'clipboard', { value: { write: vi.fn() }, configurable: true });
  vi.mocked(copyImageToClipboard).mockReset();
  vi.mocked(mfToast.error).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('the gallery shows the open image and its place, no controls for a single one, and nothing once closed', () => {
  const { rerender } = render(<ImageLightbox images={THREE} index={1} onIndexChange={vi.fn()} />);
  expect(byId('image-lightbox-current')).toHaveAttribute('src', 'b.png');
  expect(byId('image-lightbox-counter')).toHaveTextContent('2 / 3');

  rerender(<ImageLightbox images={[{ src: PNG }]} index={0} onIndexChange={vi.fn()} />);
  for (const control of ['next', 'prev', 'counter']) {
    expect(screen.queryByTestId(`image-lightbox-${control}`)).toBeNull();
  }
  fireEvent.contextMenu(byId('image-lightbox-current'));
  expect(byId('image-context-menu')).toBeInTheDocument();

  rerender(<ImageLightbox images={THREE} index={null} onIndexChange={vi.fn()} />);
  expect(screen.queryByTestId('image-lightbox-dialog')).toBeNull();
});

it.each<[string, number, () => void, (number | null)[]]>([
  ['Next', 0, () => click('image-lightbox-next'), [1]],
  ['Next on the last image', 2, () => click('image-lightbox-next'), [0]],
  ['Previous on the first image', 0, () => click('image-lightbox-prev'), [2]],
  ['ArrowRight', 0, () => fireEvent.keyDown(window, { key: 'ArrowRight' }), [1]],
  ['ArrowLeft', 1, () => fireEvent.keyDown(window, { key: 'ArrowLeft' }), [0]],
  ['a click on the image', 1, () => click('image-lightbox-current'), [null]],
  ['a click beside the image', 1, () => click('image-lightbox-dialog'), [null]],
  ['a click on the counter', 1, () => click('image-lightbox-counter'), []],
  ['the close button', 1, () => click('dialog-close'), [null]],
  ['Escape', 1, () => fireEvent.keyDown(byId('image-lightbox-dialog'), { key: 'Escape' }), [null]],
])('in the gallery, %s from image %i goes where it should', (_input, index, act, moves) => {
  const onIndexChange = vi.fn();
  render(<ImageLightbox images={THREE} index={index} onIndexChange={onIndexChange} />);
  act();
  expect(onIndexChange.mock.calls).toEqual(moves.map((move) => [move]));
});

it('a thumbnail opens its image full size; Escape, the image and the area around it close it', () => {
  render(<ZoomableImage src={REMOTE} alt="a cat" className="size-16" />);
  const thumbnail = screen.getByRole('button', { name: 'View image full size' }).querySelector('img');
  expect(thumbnail).toHaveAttribute('src', REMOTE);
  expect(thumbnail).toHaveAttribute('alt', 'a cat');
  expect(thumbnail).toHaveClass('size-16');
  const closings = [
    () => fireEvent.keyDown(byId('chat-image-zoom-dialog'), { key: 'Escape' }),
    () => click('chat-image-zoom-image'),
    () => click('chat-image-zoom-dialog'),
  ];
  for (const close of closings) {
    expect(screen.queryByTestId('chat-image-zoom-dialog')).toBeNull();
    click('chat-image-zoom-trigger');
    expect(byId('chat-image-zoom-image')).toHaveAttribute('src', REMOTE);
    close();
  }
  expect(screen.queryByTestId('chat-image-zoom-dialog')).toBeNull();
});

function openMenu(src: string) {
  render(
    <ImageContextMenu src={src}>
      <img data-testid="image" src={src} alt="" />
    </ImageContextMenu>,
  );
  fireEvent.contextMenu(byId('image'));
}

it.each<[string, CopyImageOutcome, unknown[]]>([
  ['Copied', { ok: true }, []],
  ['Copy failed', { ok: false, message: 'boom' }, [[expect.any(String), { description: 'boom' }]]],
])('Copy Image copies within the click, then says "%s"', async (label, result, toasts) => {
  vi.mocked(copyImageToClipboard).mockResolvedValue(result);
  openMenu(PNG);
  expect(byId('image-copy')).toHaveTextContent('Copy Image');
  click('image-copy');
  // WebKit only honours a clipboard write inside the click, so this must hold before any await.
  expect(vi.mocked(copyImageToClipboard).mock.calls).toEqual([[PNG]]);
  await act(async () => {});
  expect(byId('image-copy')).toHaveTextContent(label);
  expect(vi.mocked(mfToast.error).mock.calls).toEqual(toasts);
});

it.each([
  ['a source it cannot copy', REMOTE, true],
  ['a host that cannot copy images', PNG, false],
])('offers no menu for %s', (_case, src, supported) => {
  if (!supported) vi.unstubAllGlobals();
  openMenu(src);
  expect(byId('image')).toBeInTheDocument();
  expect(screen.queryByTestId('image-context-menu')).toBeNull();
});

it('the menu of an open image is the only one to open, and closing it leaves the image open', async () => {
  let copied: (result: CopyImageOutcome) => void = () => {};
  vi.mocked(copyImageToClipboard).mockReturnValue(new Promise((resolve) => (copied = resolve)));
  render(
    <MessagePathContextMenu>
      <ZoomableImage src={PNG} />
    </MessagePathContextMenu>,
  );
  click('chat-image-zoom-trigger');
  fireEvent.contextMenu(byId('chat-image-zoom-image'));
  expect(byId('image-context-menu')).toBeInTheDocument();
  expect(screen.queryByTestId('tool-card-path-copy-absolute')).toBeNull();

  click('image-copy');
  fireEvent.keyDown(byId('image-context-menu'), { key: 'Escape' });
  expect(screen.queryByTestId('image-context-menu')).toBeNull();
  expect(byId('chat-image-zoom-dialog')).toBeInTheDocument();

  // A copy that lands after the menu closed must not send its closing Escape to the image.
  await act(async () => copied({ ok: true }));
  act(() => void vi.advanceTimersByTime(1000));
  expect(byId('chat-image-zoom-dialog')).toBeInTheDocument();

  fireEvent.contextMenu(byId('chat-image-zoom-image'));
  act(() => void vi.advanceTimersByTime(0));
  fireEvent.pointerDown(document.body);
  expect(screen.queryByTestId('image-context-menu')).toBeNull();
  expect(byId('chat-image-zoom-dialog')).toBeInTheDocument();

  click('chat-image-zoom-image');
  expect(screen.queryByTestId('chat-image-zoom-dialog')).toBeNull();
});
