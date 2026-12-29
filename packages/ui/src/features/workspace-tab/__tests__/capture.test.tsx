import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';

const add = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/features/chat/composer/draft-content/use-add-to-draft', () => ({ useAddToDraft: () => add }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'chat-1' }));

import { TabFrame } from '../TabFrame';

const PNG = 'data:image/png;base64,AA==';
beforeEach(() => {
  const context = new Proxy({}, { get: () => () => undefined });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300));
  Element.prototype.setPointerCapture = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

const dragOver = (cover: HTMLElement) => {
  fireEvent.pointerDown(cover, { clientX: 20, clientY: 30 });
  fireEvent.pointerUp(cover, { clientX: 120, clientY: 90 });
};
it.each([
  ['a dragged part', dragOver, 'Region 100 × 60', { w: 100, h: 60 }],
  [
    'everything by keyboard',
    (cover: HTMLElement) => fireEvent.keyDown(cover, { key: 'Enter' }),
    'Everything on screen',
    { w: 400, h: 300 },
  ],
])('a capture of %s waits for its note before it goes into the message', async (_, take, place, region) => {
  render(<TabFrame facts={[]}>ready on :3000</TabFrame>, { wrapper: TooltipProvider });
  const capture = screen.getByRole('button', { name: 'Capture' });
  fireEvent.click(capture);
  take(screen.getByTestId('capture-region'));
  const note = await screen.findByRole('textbox', { name: `Note on ${place}` });
  expect(add).not.toHaveBeenCalled();
  fireEvent.change(note, { target: { value: 'Too slow' } });
  fireEvent.click(screen.getByTestId('picked-note-save'));
  expect(add).toHaveBeenCalledExactlyOnceWith(
    [{ kind: 'capture', type: 'screenshot', imageDataUrl: PNG, region, note: 'Too slow' }],
    true,
  );
  expect(capture).toHaveAttribute('aria-pressed', 'false');
  add.mockClear();
});
