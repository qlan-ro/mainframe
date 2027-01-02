import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { disposeCachedTerminal, getOrCreate } from '../terminal-cache';

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

beforeEach(() => {
  const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 7 }) : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), { matches: false, addListener() {}, removeListener() {} }),
  );
});
afterEach(() => {
  disposeCachedTerminal('t');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('moves the cursor two columns for an emoji, as the shell does', async () => {
  const { term } = getOrCreate('t');
  await new Promise<void>((done) => term.write('😀', done));
  expect(term.buffer.active.cursorX).toBe(2);
});
