import { expect, it, vi } from 'vitest';

const { emit } = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit }));
// The hints follow the live platform: pin macOS.
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

const { getPaletteCommands, filterCommands } = await import('../palette-commands');
const { useCheatSheetStore } = await import('@/features/shortcuts/cheat-sheet-store');

const command = (id: string) => getPaletteCommands().find((candidate) => candidate.id === id)!;

it.each([
  ['review', '⌘⇧R', { type: 'open-review' }],
  ['settings', '⌘,', { type: 'open-settings' }],
  ['sidebar', '⌘B', { type: 'toggle-sidebar' }],
  ['files', undefined, { type: 'toggle-workspace-files' }],
  ['workspace', undefined, { type: 'activate-surface', surface: 'workspace' }],
])('%s shows its registered shortcut %s and raises %o', (id, hint, intent) => {
  emit.mockClear();
  expect(command(id).hint).toBe(hint);
  command(id).run();
  expect(emit).toHaveBeenCalledExactlyOnceWith(intent);
});

it('opens the cheat sheet', () => {
  expect(command('keyboard-shortcuts')).toMatchObject({ label: 'Keyboard shortcuts', hint: '⌘/' });
  useCheatSheetStore.getState().setOpen(false);
  command('keyboard-shortcuts').run();
  expect(useCheatSheetStore.getState().open).toBe(true);
});

it('toggles scroll diagnostics', () => {
  expect(command('scroll-diagnostics').label).toBe('Turn on scroll diagnostics');
  command('scroll-diagnostics').run();
  expect(localStorage.getItem('mf:scroll-owner-trace')).toBe('1');
  expect(command('scroll-diagnostics').label).toBe('Turn off scroll diagnostics');
  command('scroll-diagnostics').run();
  expect(localStorage.getItem('mf:scroll-owner-trace')).toBeNull();
});

it('filters labels case-blind, and lists a diagnostic only for a search that names it', () => {
  const ids = (term: string) => filterCommands(getPaletteCommands(), term).map(({ id }) => id);
  expect(ids('')).toEqual([
    'new-session',
    'new-terminal',
    'new-browser-tab',
    'home',
    'tasks',
    'review',
    'settings',
    'sidebar',
    'files',
    'workspace',
    'keyboard-shortcuts',
  ]);
  expect(ids('SETT')).toEqual(['settings']);
  expect(ids('scr')).toEqual([]);
  expect(ids('scroll diag')).toEqual(['scroll-diagnostics']);
  expect(ids('scroll')).toEqual(['scroll-diagnostics', 'save-scroll-trace']);
});

it('copies the open session ID and omits the command in a draft', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    expect(command('copy-session-id')).toBeUndefined();
    const copy = getPaletteCommands(undefined, 'open-session').find((c) => c.id === 'copy-session-id');
    await copy?.run();
    expect(writeText).toHaveBeenCalledWith('open-session');
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
