/** Real xterm cell colours under the desktop style policy, which drops `style` attribute writes. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { contrast, resolveOklch, toRgba } from '@/styles/__tests__/css-color';
import { disposeCachedTerminal } from '../terminal-cache-lifecycle';

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

const root = document.documentElement;
const rgb = (value: string) => toRgba(resolveOklch(value, () => ''));

beforeEach(() => {
  const setAttribute = Element.prototype.setAttribute;
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
    if (name !== 'style') setAttribute.call(this, name, value);
  });
  const metrics = { width: 7, fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
  const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => metrics : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), { matches: false, addListener() {}, removeListener() {} }),
  );
});

afterEach(() => {
  disposeCachedTerminal('colours');
  document.body.replaceChildren();
  root.classList.remove('dark');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const lines = {
  'pasted command in reverse video': { line: '\x1b[7mgit clone repo\x1b[27m', text: 'git clone repo' },
  'blue URL inside reverse video': {
    line: '\x1b[7mopen \x1b[34mhttps://example.com\x1b[39m now\x1b[27m',
    text: 'open https://example.com now',
  },
  'blue URL in plain text': {
    line: 'open \x1b[34mhttps://example.com\x1b[39m now',
    text: 'open https://example.com now',
  },
};

const cases = (['light', 'dark'] as const).flatMap((mode) =>
  Object.entries(lines).flatMap(([name, { line, text }]) => [
    { mode, name, line, text, selected: false },
    { mode, name: `selected ${name}`, line, text, selected: true },
  ]),
);

it.each(cases)('keeps $name readable in $mode', async ({ mode, line, text, selected }) => {
  root.classList.toggle('dark', mode === 'dark');
  const { getOrCreate } = await import('../terminal-cache');
  const { wrapper, term } = getOrCreate('colours');
  document.body.append(wrapper);
  await new Promise<void>((done) => term.write(line, done));
  if (selected) term.selectAll();

  const row = () => wrapper.querySelector('.xterm-rows > div')!;
  await vi.waitFor(() => {
    expect(row().textContent!.trimEnd()).toBe(text);
    if (selected) expect(row().querySelector('.xterm-decoration-top')).not.toBeNull();
  });

  const canvas = rgb(term.options.theme!.background!);
  const cells = Array.from(row().querySelectorAll('span')).filter((span) => span.textContent!.trim());
  expect(cells.length).toBeGreaterThan(0);
  for (const cell of cells) {
    const { color, backgroundColor } = getComputedStyle(cell);
    const background = rgb(backgroundColor).a > 0 ? rgb(backgroundColor) : canvas;
    expect(contrast(rgb(color), background), cell.textContent!).toBeGreaterThanOrEqual(4.5);
  }
});
