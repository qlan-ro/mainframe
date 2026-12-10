import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToolResultImageThumbs } from '../ToolResultImageThumbs';
import { getToolImage } from '@/lib/api/tool-images';

vi.mock('@/lib/api/tool-images', () => ({ getToolImage: vi.fn() }));
const observers: IntersectionObserverCallback[] = [];
const png = (data: string) => ({ mediaType: 'image/png', data });
const image = (index: number) => ({
  ...png(''),
  uri: `/api/chats/chat/tool-result/tool/images/${index}?v=0123456789abcdef`,
});

beforeEach(() => {
  vi.clearAllMocks();
  observers.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reveal = (index: number) =>
  act(() => observers[index]!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
const thumbnail = () => screen.getByTestId('tool-result-image-tool-0');
const expectThumbnailLoaded = (data: string) =>
  waitFor(() => expect(thumbnail().querySelector('img')).toHaveAttribute('src', `data:image/png;base64,${data}`));
const expectGalleryShows = (data: string) =>
  expect(screen.getByTestId('image-lightbox-current')).toHaveAttribute('src', `data:image/png;base64,${data}`);

it('fetches a thumbnail once it is visible, then loads, fails and retries an offscreen one inside the gallery', async () => {
  let failNext!: (error: Error) => void;
  vi.mocked(getToolImage)
    .mockResolvedValueOnce(png('AAAA'))
    .mockReturnValueOnce(new Promise((_, reject) => (failNext = reject)))
    .mockResolvedValueOnce(png('BBBB'));
  render(<ToolResultImageThumbs toolCallId="tool" images={[image(0), image(1)]} />);
  expect(getToolImage).not.toHaveBeenCalled();
  reveal(0);
  await expectThumbnailLoaded('AAAA');
  expect(getToolImage).toHaveBeenCalledExactlyOnceWith(image(0).uri);

  fireEvent.load(thumbnail().querySelector('img')!);
  fireEvent.click(screen.getByLabelText('Open image'));
  expectGalleryShows('AAAA');
  fireEvent.click(screen.getByLabelText('Next image'));
  expect(screen.getByLabelText('Loading image')).toBeInTheDocument();
  expect(getToolImage).toHaveBeenLastCalledWith(image(1).uri);

  await act(async () => failNext(new Error('Disconnected')));
  expect(screen.getByLabelText('Image unavailable')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry image' }));
  await waitFor(() => expectGalleryShows('BBBB'));
  expect(getToolImage).toHaveBeenCalledTimes(3);
});

it('offers a failed thumbnail for retry in place, not for opening', async () => {
  vi.mocked(getToolImage).mockRejectedValueOnce(new Error('Not found')).mockResolvedValueOnce(png('AAAA'));
  render(<ToolResultImageThumbs toolCallId="tool" images={[image(0)]} />);
  reveal(0);
  await waitFor(() => expect(thumbnail()).toHaveAttribute('data-state', 'error'));
  expect(screen.queryByLabelText('Open image')).not.toBeInTheDocument();

  fireEvent.click(screen.getByLabelText('Retry image'));
  reveal(1);
  await expectThumbnailLoaded('AAAA');
  fireEvent.load(thumbnail().querySelector('img')!);
  expect(screen.getByLabelText('Open image')).toBeInTheDocument();
  expect(getToolImage).toHaveBeenCalledTimes(2);
});
