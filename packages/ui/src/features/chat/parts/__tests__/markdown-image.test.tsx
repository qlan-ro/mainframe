import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IMAGE_LOAD_TIMEOUT_MS, MarkdownImage } from '../MarkdownImage';

const getExternalFile = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/files', () => ({ getExternalFile }));
vi.mock('@/lib/api/http', () => ({ apiBase: () => 'http://daemon' }));

const DATA_URI = 'data:image/png;base64,AAAA';
const frameOf = (element: Element) => element.closest('[data-image-frame]');
const fallbacks = () =>
  screen.queryAllByTestId('chat-markdown-image-unavailable').map((element) => element.textContent);

beforeEach(() => void getExternalFile.mockReset());
afterEach(() => void vi.useRealTimers());

it('loads a local image once through the daemon, in a frame that never changes height, and opens it full size', async () => {
  let load: (base64: string) => void = () => {};
  getExternalFile.mockReturnValue(new Promise<string>((resolve) => (load = resolve)));
  const images = () => (
    <>
      <MarkdownImage src="file:///tmp/a.png" alt="x" />
      <MarkdownImage src="/tmp/a.png" alt="x" />
    </>
  );
  const { rerender } = render(images());
  rerender(images());
  const skeletons = screen.getAllByTestId('chat-markdown-image-skeleton');
  expect(skeletons).toHaveLength(2);
  expect(skeletons[0]).toHaveClass('h-60');

  load('AAAA');
  await waitFor(() => expect(screen.getAllByTestId('chat-image-zoom-trigger')).toHaveLength(2));
  expect(getExternalFile.mock.calls).toEqual([[0, '/tmp/a.png', 'base64']]);
  const trigger = screen.getAllByTestId('chat-image-zoom-trigger')[0]!;
  expect(frameOf(trigger)).toHaveClass('h-60');
  const image = trigger.querySelector('img');
  expect(image).toHaveAttribute('src', DATA_URI);
  expect(image).toHaveClass('max-h-60', 'max-w-full', 'object-contain');
  fireEvent.click(trigger);
  expect(screen.getByTestId('chat-image-zoom-dialog')).toBeInTheDocument();
});

it('reads the file again for each new message, after a failure and after a change', async () => {
  const show = () => render(<MarkdownImage src="/tmp/shot.png" alt="Shot" />);
  getExternalFile.mockRejectedValueOnce(new Error('404'));
  show();
  await waitFor(() => expect(fallbacks()).toEqual(['Shot (image unavailable)']));

  for (const base64 of ['AAAA', 'BBBB']) {
    getExternalFile.mockResolvedValueOnce(base64);
    show();
    await waitFor(() =>
      expect(screen.getAllByAltText('Shot').pop()).toHaveAttribute('src', `data:image/png;base64,${base64}`),
    );
  }
});

it.each([
  ['/tmp/missing.png', 'Shot', 'Shot', 1],
  ['/tmp/dir/missing.png', '', 'missing.png', 1],
  ['/tmp/a.txt', 't', 't', 0],
])('names the image it cannot show: %s with alt "%s"', async (src, alt, name, reads) => {
  getExternalFile.mockRejectedValue(new Error('404'));
  const { container } = render(<MarkdownImage src={src} alt={alt} />);
  await waitFor(() => expect(fallbacks()).toEqual([`${name} (image unavailable)`]));
  expect(screen.getByText(name)).toBeInTheDocument();
  expect(container.querySelector('img')).toBeNull();
  expect(getExternalFile).toHaveBeenCalledTimes(reads);
});

it('shows web and data images directly, in a reserved frame, and only a broken one as its alt text', () => {
  vi.useFakeTimers();
  render(
    <>
      <MarkdownImage src="https://x.com/a.png" alt="web" />
      <MarkdownImage src={DATA_URI} alt="data" />
      <MarkdownImage src="https://x.com/b.png" alt="Diagram" />
    </>,
  );
  expect(getExternalFile).not.toHaveBeenCalled();
  const frames = ['web', 'data'].map((alt) => frameOf(screen.getByAltText(alt)));
  for (const frame of frames) expect(frame).toHaveClass('h-60', 'animate-pulse');

  for (const alt of ['web', 'data']) fireEvent.load(screen.getByAltText(alt));
  fireEvent.error(screen.getByAltText('Diagram'));
  act(() => void vi.advanceTimersByTime(IMAGE_LOAD_TIMEOUT_MS * 2));
  for (const alt of ['web', 'data']) {
    const image = screen.getByAltText(alt);
    expect(frameOf(image)).toHaveClass('h-60');
    expect(frameOf(image)).not.toHaveClass('animate-pulse');
    expect(image).toHaveClass('max-h-60', 'max-w-full', 'object-contain');
  }
  expect(fallbacks()).toEqual(['Diagram (image unavailable)']);
  expect(screen.queryByAltText('Diagram')).toBeNull();
});

it('gives up on an image whose request hangs, and ignores a late answer', async () => {
  vi.useFakeTimers();
  let load: (base64: string) => void = () => {};
  getExternalFile.mockReturnValue(new Promise<string>((resolve) => (load = resolve)));
  const { container } = render(
    <>
      <MarkdownImage src="https://x.com/slow.png" alt="Web" />
      <MarkdownImage src="/tmp/slow.png" alt="Local" />
    </>,
  );
  act(() => void vi.advanceTimersByTime(IMAGE_LOAD_TIMEOUT_MS - 1));
  expect(screen.getByAltText('Web')).toBeInTheDocument();
  expect(screen.getByTestId('chat-markdown-image-skeleton')).toBeInTheDocument();

  act(() => void vi.advanceTimersByTime(1));
  await act(async () => load('AAAA'));
  expect(fallbacks()).toEqual(['Web (image unavailable)', 'Local (image unavailable)']);
  expect(container.querySelector('img')).toBeNull();
});
