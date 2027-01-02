import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import '@xterm/xterm/css/xterm.css';
import { chordList, matchesChord, resolveChord } from '@/features/shortcuts/chord';
import { dispatchableShortcuts } from '@/features/shortcuts/effective-bindings';
import { isEligibleTarget } from '@/features/shortcuts/eligibility';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { SHORTCUTS } from '@/features/shortcuts/registry';
import { cache, watchTerminalTheme, type CachedTerminal } from './terminal-cache-lifecycle';
import { writeCellStylesThroughCssom } from './xterm-cell-styles';

export { disposeCachedTerminal, getCachedTerminal, type CachedTerminal } from './terminal-cache-lifecycle';

const lightAnsi = {
  black: '#252529',
  red: '#902d37',
  green: '#135834',
  yellow: '#684a00',
  blue: '#174685',
  magenta: '#6e347c',
  cyan: '#135356',
  white: '#424249',
  brightBlack: '#67676c',
  brightRed: '#c70016',
  brightGreen: '#1d7a46',
  brightYellow: '#826000',
  brightBlue: '#0063cc',
  brightMagenta: '#9a408a',
  brightCyan: '#06747b',
  brightWhite: '#727278',
};

const darkAnsi = {
  black: '#85858d',
  red: '#dd7076',
  green: '#4cc38a',
  yellow: '#c8a659',
  blue: '#78a8ea',
  magenta: '#c28bda',
  cyan: '#58b9c3',
  white: '#c7c7cc',
  brightBlack: '#a3a3ab',
  brightRed: '#ff8a80',
  brightGreen: '#7ee787',
  brightYellow: '#f4ce76',
  brightBlue: '#a3ceff',
  brightMagenta: '#eca8f3',
  brightCyan: '#93e2e8',
  brightWhite: '#f4f4f5',
};

function readTerminalTheme(root: HTMLElement): ITheme {
  const dark = root.classList.contains('dark');
  const style = getComputedStyle(root);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const background = color('--background', dark ? '#171717' : '#ffffff');
  const foreground = color('--ink-secondary', dark ? '#c7c7cc' : '#48484a');
  const scrollbarInk = color('--foreground', dark ? '#ececec' : '#1f1f1f');
  const ansi = dark ? darkAnsi : lightAnsi;
  return {
    ...ansi,
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    brightRed: color('--mf-tr-term-err', ansi.brightRed),
    brightGreen: color('--mf-tr-term-ok', ansi.brightGreen),
    selectionBackground: color('--text-selection', dark ? '#0a84ff6b' : '#0a84ff42'),
    selectionForeground: foreground,
    scrollbarSliderBackground: `${scrollbarInk}42`,
    scrollbarSliderHoverBackground: `${scrollbarInk}6b`,
    scrollbarSliderActiveBackground: `${scrollbarInk}6b`,
    overviewRulerBorder: '#00000000',
  };
}

const FONT_SIZE = 12;
const FONT_FAMILY = "ui-monospace, 'SF Mono', Menlo, monospace";

function terminalLineHeight(): number {
  const context = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
  if (!context) return 19 / 14;
  context.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
  const metrics = context.measureText('W');
  const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
  return 19.001 / (height || 14);
}

const CHAT_SWITCHES = SHORTCUTS.filter(({ id }) => id === 'sessions.tab-next' || id === 'sessions.tab-prev');

/** The chords that switch chats, ⌃⇥ and ⌃⇧⇥ unless rebound. xterm would send them to the shell and stop the event. */
function leavesToApp(event: KeyboardEvent): boolean {
  const isMac = isMacPlatform();
  return dispatchableShortcuts(CHAT_SWITCHES, useKeybindingsStore.getState().overrides).some((entry) =>
    chordList(entry).some((bound) => {
      const chord = resolveChord(bound, isMac);
      return matchesChord(event, chord) && isEligibleTarget(event.target, entry, chord);
    }),
  );
}

/** Build (or return the cached) xterm for `id`, opened into a detached wrapper. */
export function getOrCreate(id: string): CachedTerminal {
  const existing = cache.get(id);
  if (existing) return existing;

  const root = document.documentElement;
  const wrapper = document.createElement('div');
  wrapper.className = 'h-full w-full';

  const term = new Terminal({
    cursorBlink: true,
    // `term.unicode` is a proposed API.
    allowProposedApi: true,
    // The lane FitAddon leaves for the overlay thumb and its inset.
    overviewRuler: { width: 10 },
    fontSize: FONT_SIZE,
    fontFamily: FONT_FAMILY,
    lineHeight: terminalLineHeight(),
    minimumContrastRatio: 4.5,
    theme: readTerminalTheme(root),
  });

  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);
  // Shells count an emoji as two columns; xterm's built-in table counts one.
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.open(wrapper);
  term.attachCustomKeyEventHandler((event) => !leavesToApp(event));
  writeCellStylesThroughCssom(term);

  // Tauri's boot style nonce also covers xterm's generated styles before attachment.
  const nonce = document.head.querySelector<HTMLStyleElement>('style[nonce]')?.nonce;
  if (nonce) {
    for (const style of wrapper.querySelectorAll('style')) style.nonce = nonce;
  }

  const entry: CachedTerminal = { wrapper, term, fitAddon, disposers: [] };
  cache.set(id, entry);
  watchTerminalTheme(root, readTerminalTheme);
  return entry;
}
