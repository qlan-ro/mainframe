/** The app-root shortcuts as AppShell mounts them: a real chord through the real dispatcher to the real action. */
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const { emit, platform } = vi.hoisted(() => ({ emit: vi.fn(), platform: { isMac: true } }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit }));
// jsdom reports a Linux-ish platform, where `mod` resolves to Ctrl.
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => platform.isMac }));

import { useUiPrefs } from '@/store/ui-prefs';
import { useCheatSheetStore } from '@/features/shortcuts/cheat-sheet-store';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useAppShortcutActions } from '../use-app-shortcut-actions';

const onNewSession = vi.fn();

const mountShortcuts = () =>
  renderHook(() => {
    useShortcutDispatcher();
    useAppShortcutActions({ onNewSession });
  });

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

const emitted = (type: string) => () => expect(emit.mock.calls).toEqual([[{ type }]]);

beforeEach(() => {
  platform.isMac = true;
  vi.clearAllMocks();
  useUiPrefs.setState({ sidebarView: 'chats' });
  useCheatSheetStore.setState({ open: false });
});

it.each<[string, KeyboardEventInit, () => void]>([
  ['⌘K opens the search palette', { metaKey: true, code: 'KeyK' }, emitted('open-search-palette')],
  ['⇧⌘R opens the review', { metaKey: true, shiftKey: true, code: 'KeyR' }, emitted('open-review')],
  ['⌘B toggles the sidebar', { metaKey: true, code: 'KeyB' }, emitted('toggle-sidebar')],
  ['⌘N starts a session', { metaKey: true, code: 'KeyN' }, () => expect(onNewSession).toHaveBeenCalledTimes(1)],
  [
    '⌘, shows the Settings view',
    { metaKey: true, code: 'Comma' },
    () => expect(useUiPrefs.getState().sidebarView).toBe('settings'),
  ],
  [
    '⌘/ opens the cheat sheet',
    { metaKey: true, code: 'Slash' },
    () => expect(useCheatSheetStore.getState().open).toBe(true),
  ],
])('%s', (_name, init, assertRan) => {
  mountShortcuts();
  const event = press(init);
  assertRan();
  expect(event.defaultPrevented).toBe(true);
});

it('answers Ctrl off macOS, no unbound chord, and nothing once the shell unmounts', () => {
  platform.isMac = false;
  const { unmount } = mountShortcuts();
  press({ ctrlKey: true, code: 'KeyG' });
  expect(emit).not.toHaveBeenCalled();
  press({ ctrlKey: true, code: 'KeyK' });
  emitted('open-search-palette')();
  unmount();
  press({ ctrlKey: true, code: 'KeyK' });
  expect(emit).toHaveBeenCalledTimes(1);
});
