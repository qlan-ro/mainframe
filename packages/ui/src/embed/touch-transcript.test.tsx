import { afterEach, expect, it, vi } from 'vitest';
import { installTouchTranscript } from './touch-transcript';

afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('enables touch density and reveals only the active gate field after a viewport resize', () => {
  const viewport = new EventTarget();
  vi.stubGlobal('visualViewport', viewport);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  document.body.innerHTML = '<div data-chat-gate><input data-slot="questionnaire-input"></div><textarea></textarea>';
  const other = document.querySelector('input')!;
  const outside = document.querySelector('textarea')!;
  other.scrollIntoView = vi.fn();

  installTouchTranscript();
  expect(document.documentElement.dataset.transcriptDensity).toBe('touch');
  other.focus();
  viewport.dispatchEvent(new Event('resize'));
  frames.shift()!(0);
  expect(other.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });

  viewport.dispatchEvent(new Event('resize'));
  outside.focus();
  frames.shift()!(0);
  expect(other.scrollIntoView).toHaveBeenCalledTimes(1);
  viewport.dispatchEvent(new Event('resize'));
  expect(frames).toHaveLength(0);
});
