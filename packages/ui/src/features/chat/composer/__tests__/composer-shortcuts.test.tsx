/** App shortcuts and the composer, through the real dispatcher: ⌘K from the field, and ⌘L back to it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Harness } from './composer-field-harness';
import { act, fireEvent, render } from '@testing-library/react';
import { useAppShortcutActions } from '@/app/use-app-shortcut-actions';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useOverlaysStore } from '@/store/overlays';
import { focusVisibleComposer } from '../focus-composer';
import { FIELD_MODES, findField, pressKey, setFieldMode } from './composer-field-driver';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

function Shortcuts() {
  useShortcutDispatcher();
  useAppShortcutActions({ onNewSession: () => {} });
  useShortcutAction('chat.focus-composer', focusVisibleComposer);
  return null;
}

let unsubscribe: () => void;
beforeEach(() => {
  unsubscribe = subscribeToFileIntents();
  useOverlaysStore.getState().setPaletteOpen(false);
});
afterEach(() => {
  unsubscribe();
  setFieldMode('textarea');
  document.body.innerHTML = '';
});

it.each(FIELD_MODES)('⌘K opens the command palette from the focused %s composer', async (mode) => {
  setFieldMode(mode);
  render(
    <>
      <Shortcuts />
      <Harness />
    </>,
  );
  const field = await findField();
  act(() => field.focus());
  expect(field).toHaveFocus();

  pressKey(field, 'k', { code: 'KeyK', metaKey: true });

  expect(useOverlaysStore.getState().paletteOpen).toBe(true);
});

const composer = (id: string) => `<textarea id="${id}" data-mf-composer-input></textarea>`;
const chatTab = (state: 'active' | 'hidden') =>
  `<div data-conversation-tab="${state}">${composer(`${state}-tab`)}<button id="${state}-row"></button></div>`;

it.each([
  ['the conversation, from elsewhere on the page', composer('conversation'), 'outside', 'conversation'],
  [
    'the conversation, while the chat before it still has its box',
    `<div data-kept-chat="hidden">${composer('left')}</div>${composer('conversation')}`,
    'outside',
    'conversation',
  ],
  [
    'the conversation, whatever chat tabs the workspace shows',
    chatTab('hidden') + chatTab('active') + composer('conversation'),
    'outside',
    'conversation',
  ],
  ['the workspace tab the keyboard is in', composer('conversation') + chatTab('active'), 'active-row', 'active-tab'],
  [
    'the chat tab in front when the conversation is hidden',
    chatTab('hidden') + chatTab('active'),
    'outside',
    'active-tab',
  ],
  ['nothing when no composer is on screen', '', 'outside', 'outside'],
])('⌘L means %s', (_target, html, from, expected) => {
  document.body.innerHTML = `<button id="outside"></button>${html}`;
  render(<Shortcuts />);
  document.getElementById(from)!.focus();

  fireEvent.keyDown(window, { code: 'KeyL', metaKey: true, cancelable: true });

  expect(document.activeElement!.id).toBe(expected);
});
