/**
 * The single source of truth for every app-level shortcut. Declarative data
 * only — no store, intent or React import (D4): handlers register separately
 * via `useShortcutAction`, so a chord with no registered handler is inert.
 */
import type { ShortcutDescriptor } from './shortcut-types';

/** ⌘1…⌘9 (Ctrl+1…9 off macOS), one chord per session-tab index. No platform
 *  split: the digits belong to the tabs on every platform now that the surface
 *  toggles have moved off them. */
const TAB_BY_INDEX_CHORDS = Array.from({ length: 9 }, (_, i) => ({
  code: `Digit${i + 1}`,
  mod: true,
}));

export const SHORTCUTS = [
  {
    id: 'sessions.new',
    chord: { code: 'KeyN', mod: true },
    label: 'New session',
    group: 'Sessions',
    // Holding ⌘N past the OS key-repeat delay must count as one trigger, not
    // a New-session sequence per repeat keydown (todo #365).
    ignoreRepeat: true,
    modalYielding: true,
  },
  {
    id: 'sessions.tab-by-index',
    chord: TAB_BY_INDEX_CHORDS,
    label: 'Open session 1 to 9 in the sidebar',
    group: 'Sessions',
    modalYielding: true,
  },
  {
    id: 'sessions.tab-next',
    chord: { code: 'Tab', ctrl: true },
    label: 'Back to the previous session',
    group: 'Sessions',
    modalYielding: true,
  },
  {
    id: 'sessions.tab-prev',
    chord: { code: 'Tab', ctrl: true, shift: true },
    label: 'Forward to the next session',
    group: 'Sessions',
    modalYielding: true,
  },
  {
    id: 'sessions.open-beside',
    chord: { code: 'Backslash', mod: true, shift: true },
    label: 'Open the previous session beside this one',
    group: 'Sessions',
    editorYielding: true,
  },
  {
    id: 'sessions.close-beside',
    chord: { code: 'Backslash', mod: true },
    label: 'Close the session beside this one',
    group: 'Sessions',
  },
  {
    id: 'sessions.toggle-sidebar',
    chord: { code: 'KeyB', mod: true },
    label: 'Show or hide the sidebar',
    group: 'Sessions',
  },
  {
    id: 'chat.session-details',
    chord: { code: 'KeyI', mod: true },
    label: 'Show or hide session details',
    group: 'Chat',
    editorYielding: true,
  },
  {
    id: 'chat.find',
    chord: { code: 'KeyF', mod: true },
    label: 'Find in this chat',
    group: 'Chat',
    editorYielding: true,
  },
  {
    id: 'chat.focus-composer',
    chord: { code: 'KeyL', mod: true },
    label: 'Go to the message box, then the request above it',
    group: 'Chat',
    editorYielding: true,
  },
  {
    id: 'chat.set-aside',
    chord: { code: 'KeyS', mod: true },
    label: 'Set your message aside, or bring it back',
    group: 'Chat',
    editorYielding: true,
    ignoreRepeat: true,
  },
  {
    id: 'chat.stop',
    chord: { code: 'Period', mod: true },
    label: 'Stop the agent and its sub-agents',
    group: 'Chat',
    ignoreRepeat: true,
  },
  {
    id: 'chat.project-picker',
    chord: { code: 'Semicolon', mod: true },
    label: 'Choose the project of a new session',
    group: 'Chat',
  },
  {
    id: 'chat.text-larger',
    chord: { code: 'Equal', mod: true },
    keys: ['+', '='],
    label: 'Larger chat text',
    group: 'Chat',
  },
  {
    id: 'chat.text-smaller',
    chord: { code: 'Minus', mod: true },
    keys: ['-'],
    label: 'Smaller chat text',
    group: 'Chat',
  },
  {
    id: 'chat.text-reset',
    chord: { code: 'Digit0', mod: true },
    keys: ['0'],
    label: 'Normal chat text',
    group: 'Chat',
  },
  // The next three act only in the composer's field, which handles the keys
  // itself; they are listed so the cheat sheet names them.
  {
    id: 'composer.send-other-way',
    chord: { code: 'Enter', alt: true },
    label: 'Queue or steer, whichever Enter doesn’t do',
    group: 'Chat',
    fixed: true,
  },
  {
    id: 'composer.ask-side',
    chord: { code: 'Enter', mod: true, shift: true },
    label: 'Ask in the side chat, from the message box',
    group: 'Chat',
    fixed: true,
  },
  {
    id: 'composer.cycle-permission',
    chord: { code: 'Tab', shift: true },
    label: 'Interactive or Auto-Edits, from the message box',
    group: 'Chat',
    fixed: true,
  },
  {
    id: 'workspace.toggle-chat',
    chord: { code: 'KeyC', mod: true, shift: true },
    label: 'Show or hide the chat',
    group: 'Workspace',
  },
  {
    id: 'workspace.toggle-workspace',
    chord: { code: 'KeyW', mod: true, shift: true },
    label: 'Show or hide the workspace',
    group: 'Workspace',
  },
  {
    id: 'workspace.search-files',
    chord: { code: 'KeyP', mod: true },
    label: 'Search project files',
    group: 'Workspace',
    modalYielding: true,
  },
  {
    id: 'workspace.new-terminal',
    // ⌘J is VS Code's Toggle Panel, which is where its terminal lives — the
    // habit issue #374 asked for. Here it opens a terminal outright; the
    // intent reveals the Workspace surface on its way, so one key is enough.
    chord: { code: 'KeyJ', mod: true },
    label: 'New terminal',
    group: 'Workspace',
  },
  {
    id: 'workspace.new-url-tab',
    // ⌘T is the platform's "new tab" and this opens a browser tab, so it takes
    // the chord even though ⌘⇧T is New task rather than its sibling.
    chord: { code: 'KeyT', mod: true },
    label: 'New browser tab',
    group: 'Workspace',
  },
  {
    id: 'workspace.comment',
    chord: { code: 'KeyM', mod: true, shift: true },
    label: 'Comment on the line you are on in a file',
    group: 'Workspace',
    fixed: true,
  },
  {
    id: 'app.search-palette',
    // ⌘K is what this palette is: a spotlight over files, sessions, symbols and
    // commands, the Slack/Linear/Notion gesture. ⌘O means "Open a file…" on
    // macOS, which is a different promise — and one this app could keep later.
    // CodeMirror binds Shift-Mod-k (delete line) but not Mod-k, so the editor
    // is safe; ⌘⇧K is the one to leave alone.
    chord: { code: 'KeyK', mod: true },
    label: 'Search and commands',
    group: 'App',
  },
  { id: 'app.home', chord: { code: 'KeyH', mod: true, shift: true }, label: 'Home', group: 'App', modalYielding: true },
  { id: 'app.tasks', chord: { code: 'KeyT', mod: true, alt: true }, label: 'Tasks', group: 'App', modalYielding: true },
  { id: 'app.review', chord: { code: 'KeyR', mod: true, shift: true }, label: 'Review changes', group: 'App' },
  { id: 'app.settings', chord: { code: 'Comma', mod: true }, label: 'Settings', group: 'App' },
  { id: 'app.quick-task', chord: { code: 'KeyT', mod: true, shift: true }, label: 'New task', group: 'App' },
  {
    id: 'app.cheat-sheet',
    chord: { code: 'Slash', mod: true },
    label: 'Keyboard shortcuts',
    group: 'App',
    editorYielding: true,
  },
  {
    id: 'app.automations',
    chord: { code: 'KeyA', mod: true, shift: true },
    label: 'Automations',
    group: 'App',
    dev: true,
  },
] as const satisfies readonly ShortcutDescriptor[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

// `ShortcutId` is derived from `SHORTCUTS`, so a real id is always found — the
// lookup exists to give callers the descriptor, not to validate the id.
export function shortcutById(id: ShortcutId): ShortcutDescriptor {
  return SHORTCUTS.find((entry) => entry.id === id) as ShortcutDescriptor;
}

export function visibleShortcuts(
  entries: readonly ShortcutDescriptor[],
  { dev }: { dev: boolean },
): readonly ShortcutDescriptor[] {
  return dev ? entries : entries.filter((entry) => !entry.dev);
}
