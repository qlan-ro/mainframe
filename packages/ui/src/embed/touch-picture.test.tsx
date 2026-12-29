import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ZoomableImage } from '@/features/chat/parts/ZoomableImage';
import { installTouchTranscript } from './touch-transcript';

const scrollTo = vi.fn();

beforeEach(() => {
  scrollTo.mockReset();
  installTouchTranscript();
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(2880);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(1440);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 340, 200));
  Element.prototype.scrollTo = scrollTo;
});
afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.transcriptDensity;
  delete (Element.prototype as { scrollTo?: unknown }).scrollTo;
});

const openAt = (clientX: number, clientY: number) => {
  render(<ZoomableImage src="data:image/png;base64,AAAA" alt="Checkout" name="checkout-before.png" />);
  fireEvent.click(screen.getByRole('button', { name: 'View image full size' }), { clientX, clientY });
  fireEvent.load(screen.getByTestId('chat-image-zoom-image'));
};

it('opens a picture at the tapped spot, as large as on the desktop, and shows the whole of it on demand', () => {
  openAt(20 + 340 * 0.75, 100 + 200 * 0.5);
  expect(screen.getByRole('dialog', { name: 'checkout-before.png' })).toBeInTheDocument();
  const picture = () => screen.getByTestId('chat-image-zoom-image');
  expect(picture()).toHaveStyle({ width: '1440px' });
  expect(scrollTo).toHaveBeenLastCalledWith(1440 * 0.75 - 200, 900 * 0.5 - 300);

  fireEvent.click(screen.getByRole('button', { name: 'Whole picture' }));
  expect(picture().style.width).toBe('');
  expect(screen.queryByRole('button', { name: 'Whole picture' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show checkout-before.png larger' }), {
    clientX: 20,
    clientY: 100,
  });
  expect(picture()).toHaveStyle({ width: '1440px' });
  expect(scrollTo).toHaveBeenLastCalledWith(-200, -300);
});

it('opens a phone’s own screenshot at the width it had on that phone', () => {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1170);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(2532);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(340);
  openAt(100, 150);
  expect(screen.getByTestId('chat-image-zoom-image')).toHaveStyle({ width: '390px' });
});

it('shows a picture that already fits as it is', () => {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(320);
  openAt(100, 150);
  expect(screen.queryByRole('button', { name: /Whole picture|larger/ })).toBeNull();
});
