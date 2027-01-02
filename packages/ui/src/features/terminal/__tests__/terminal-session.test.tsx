/** A terminal's life: the PTY session behind it, the cached xterm it draws into, and the pane that shows it. */
import { readFileSync } from 'node:fs';
import { act, render, screen } from '@testing-library/react';
import type { ITerminalOptions } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

// xterm draws on a canvas jsdom does not have.
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    constructor(public options: ITerminalOptions) {}
    private parsed = new Set<() => void>();
    write = vi.fn(() => this.parsed.forEach((heard) => heard()));
    input = vi.fn();
    onWriteParsed = (heard: () => void) => {
      this.parsed.add(heard);
      return { dispose: () => this.parsed.delete(heard) };
    };
    focus = vi.fn();
    open = vi.fn((wrapper: HTMLElement) => {
      wrapper.append(document.createElement('style'), document.createElement('style'));
    });
    dispose = vi.fn();
    loadAddon = vi.fn();
    unicode = { activeVersion: '6' };
    attachCustomKeyEventHandler = vi.fn();
    buffer = { active: { viewportY: 0, baseY: 0 } };
    getSelection = () => '';
    onSelectionChange = vi.fn(() => ({ dispose: vi.fn() }));
    onScroll = vi.fn(() => ({ dispose: vi.fn() }));
    onData = vi.fn(() => ({ dispose: vi.fn() }));
    onResize = vi.fn(() => ({ dispose: vi.fn() }));
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit = vi.fn();
  },
}));
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { contrast, parseRules, resolveOklch, toRgba } from '@/styles/__tests__/css-color';
import { createTerminalSession } from '../create-terminal';
import { disposeCachedTerminal, getCachedTerminal, getOrCreate } from '../terminal-cache';
import { cache } from '../terminal-cache-lifecycle';
import { claimTerminalFocus, requestTerminalFocus } from '../terminal-focus';
import { TerminalInstance } from '../TerminalInstance';

const root = document.documentElement;

afterEach(() => {
  for (const id of [...cache.keys()]) disposeCachedTerminal(id);
  requestTerminalFocus('nobody');
  root.classList.remove('dark');
});

it('allows xterm to style columns and the cursor under the desktop style policy', () => {
  const boot = document.createElement('style');
  boot.nonce = 'desktop-style';
  document.head.append(boot);
  try {
    const { wrapper } = getOrCreate('desktop');
    expect(Array.from(wrapper.querySelectorAll('style'), (style) => style.nonce)).toEqual([boot.nonce, boot.nonce]);
  } finally {
    disposeCachedTerminal('desktop');
    boot.remove();
  }
});

describe('createTerminalSession', () => {
  const create = vi.fn();
  const open = () => createTerminalSession({ cwd: '/wd', cols: 80, rows: 24 });
  const written = (id: string) => vi.mocked(getCachedTerminal(id)!.term.write).mock.calls.join('');

  beforeEach(() => {
    create.mockReset().mockResolvedValue({ write: vi.fn(), resize: vi.fn(), kill: vi.fn() });
    const host = new FakeHostBridge();
    host.terminal.create = create;
    setHostForTesting(host);
  });
  afterEach(() => resetHostForTesting());

  it('opens a PTY of the asked size and says when its process exits', async () => {
    const { id, title } = await open();
    expect(title).toBe('Terminal');
    expect(create).toHaveBeenCalledWith({ id, cwd: '/wd', cols: 80, rows: 24 }, expect.anything());
    create.mock.calls[0]![1].onExit(0);
    expect(written(id)).toContain('[process exited]');
  });

  // Each session decodes its own byte stream: a shared decoder would corrupt a character split across chunks.
  it('keeps interleaved multibyte output apart across two sessions', async () => {
    const a = await open();
    const b = await open();
    const [toA, toB] = create.mock.calls.map(([, handlers]) => handlers.onData as (bytes: Uint8Array) => void);
    toA!(new Uint8Array([0xe2, 0x82])); // the first two bytes of "€"
    toB!(new Uint8Array([0x41]));
    toA!(new Uint8Array([0xac]));
    expect(written(a.id)).toBe('€');
    expect(written(b.id)).toBe('A');
  });

  it('types a command once the shell has drawn its prompt, and never presses Enter', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const { id } = await createTerminalSession({ cwd: '/wd', cols: 80, rows: 24, typed: 'pnpm test' });
    const { input } = getCachedTerminal(id)!.term;
    const print = (text: string) => create.mock.calls[0]![1].onData(new TextEncoder().encode(text));
    vi.advanceTimersByTime(1000);
    print('Welcome');
    vi.advanceTimersByTime(100);
    print('shop % ');
    vi.advanceTimersByTime(100);
    expect(input).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    print('pnpm test');
    vi.advanceTimersByTime(3000);
    expect(input).toHaveBeenCalledExactlyOnceWith('pnpm test');
  });

  it('leaves no terminal behind when the PTY cannot be created', async () => {
    create.mockRejectedValueOnce(new Error('boom'));
    await expect(open()).rejects.toThrow('boom');
    expect(cache.size).toBe(0);
  });
});

describe('the terminal cache', () => {
  it('keeps one opened terminal per id until it is disposed', () => {
    const first = getOrCreate('t');
    expect(first.term.open).toHaveBeenCalledWith(first.wrapper);
    expect(getOrCreate('t')).toBe(first);

    disposeCachedTerminal('t');
    expect(first.term.dispose).toHaveBeenCalled();
    expect(getCachedTerminal('t')).toBeUndefined();
    expect(getOrCreate('t')).not.toBe(first);
  });

  it('drops a disposed terminal’s focus request, and nobody else’s', () => {
    for (const [requested, claimed] of [
      ['t', false],
      ['other', true],
    ] as const) {
      getOrCreate('t');
      requestTerminalFocus(requested);
      disposeCachedTerminal('t');
      expect(claimTerminalFocus(requested), requested).toBe(claimed);
    }
  });

  it('re-themes mounted and detached terminals in place', async () => {
    const mounted = getOrCreate('mounted');
    const detached = getOrCreate('detached');
    document.body.append(mounted.wrapper);
    expect(mounted.term.options.theme?.background).toBe('#ffffff');

    root.classList.add('dark');
    await Promise.resolve();
    expect(mounted.term.options.theme?.background).toBe('#171717');
    expect(detached.term.options.theme).toEqual(mounted.term.options.theme);
    expect(getCachedTerminal('mounted')?.term).toBe(mounted.term);
    expect(mounted.term.open).toHaveBeenCalledTimes(1);
    expect(mounted.term.dispose).not.toHaveBeenCalled();
  });

  it.each(['light', 'dark'])('has sixteen readable ANSI colours in %s', (mode) => {
    const dark = mode === 'dark';
    const sheets = ['../../../styles/globals.css', '../../../styles/domain-tokens.css', '../../chat/transcript.css'];
    const tokens: Record<string, string> = Object.assign(
      {},
      ...sheets.map((file) => {
        const rules = parseRules(readFileSync(new URL(file, import.meta.url), 'utf8'));
        return { ...rules.get(':root'), ...(dark && rules.get('.dark')) };
      }),
    );
    const resolveToken = (name: string): string => {
      const reference = /^var\((--[\w-]+)\)$/.exec(tokens[name]!)?.[1];
      return reference ? resolveToken(reference) : tokens[name]!;
    };
    const rgb = (value: string) => toRgba(resolveOklch(value, resolveToken));
    const themeTokens = ['--background', '--mf-tr-term-err', '--mf-tr-term-ok'];
    for (const name of themeTokens) root.style.setProperty(name, resolveToken(name));
    root.classList.toggle('dark', dark);

    const { minimumContrastRatio, theme } = getOrCreate('ansi').term.options;
    for (const name of themeTokens) root.style.removeProperty(name);
    const names = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];
    const palette = theme as Record<string, string>;
    const colours = names.flatMap((name) => [palette[name.toLowerCase()]!, palette[`bright${name}`]!]);
    expect(new Set(colours).size).toBe(16);
    for (const colour of colours) {
      expect(colour).toMatch(/^#[\da-f]{6}$/i);
      expect(contrast(rgb(colour), rgb(palette.background!)), colour).toBeGreaterThanOrEqual(4.5);
    }
    expect(minimumContrastRatio).toBe(4.5);
  });
});

describe('TerminalInstance', () => {
  const pane = (id: string, visible = true) => <TerminalInstance terminalId={id} visible={visible} />;
  const focus = (id: string) => getCachedTerminal(id)!.term.focus;

  it('shows the cached terminal, and keeps it with its output across an unmount', () => {
    const { unmount } = render(pane('a'));
    const { wrapper, term } = getCachedTerminal('a')!;
    expect(screen.getByTestId('run-terminal-a')).toContainElement(wrapper);
    unmount();
    expect(term.dispose).not.toHaveBeenCalled();
    render(pane('a'));
    expect(screen.getByTestId('run-terminal-a')).toContainElement(wrapper);
  });

  // Session switches and surface reveals remount terminals; focusing on those would pull the caret out of the composer.
  it('takes focus only for a request, and only the terminal it names', () => {
    render(pane('a'));
    render(pane('b'));
    expect(focus('a')).not.toHaveBeenCalled();
    act(() => requestTerminalFocus('a'));
    expect(focus('a')).toHaveBeenCalledTimes(1);
    expect(focus('b')).not.toHaveBeenCalled();
  });

  it.each([
    ['as it mounts visible', true],
    ['once it becomes visible', false],
  ])('claims a request made before it mounted %s, and only once', (_name, visible) => {
    requestTerminalFocus('a');
    const { rerender, unmount } = render(pane('a', visible));
    expect(focus('a')).toHaveBeenCalledTimes(visible ? 1 : 0);
    rerender(pane('a'));
    expect(focus('a')).toHaveBeenCalledTimes(1);
    unmount();
    render(pane('a'));
    expect(focus('a')).toHaveBeenCalledTimes(1);
  });
});
