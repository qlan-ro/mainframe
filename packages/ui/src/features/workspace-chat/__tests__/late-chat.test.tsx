/** Whether a chat that opens late may take the keyboard from what the person does by then. */
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { takeTurn } from '@/features/sessions/navigation-turn';
import { openLateChat } from '../late-chat';

let mainThreadId: string;
const threadItems = [{ id: 'slot', remoteId: 'parent' }, { id: 'other' }];
const threads = { getState: () => ({ mainThreadId, threadItems }) } as unknown as Parameters<typeof openLateChat>[0];
const field = () => document.querySelector('textarea')!;
const menuItem = () => document.querySelector('button')!;

beforeEach(() => {
  mainThreadId = 'slot';
  document.body.innerHTML = '<textarea></textarea><button>Open side chat</button><p>Transcript</p>';
});
afterEach(() => void (document.body.innerHTML = ''));

it.each<[string, HTMLElement['tagName'], meanwhile: () => void, takesFocus: boolean]>([
  ['does nothing, with the caret in a message box', 'textarea', () => {}, true],
  ['holds ⌘ to switch apps', 'textarea', () => fireEvent.keyDown(field(), { key: 'Meta', metaKey: true }), true],
  ['types on in that box', 'textarea', () => fireEvent.keyDown(field(), { key: 'a' }), false],
  [
    'pastes with the mouse',
    'textarea',
    () => fireEvent(field(), new InputEvent('beforeinput', { bubbles: true })),
    false,
  ],
  ['clicks into the box', 'button', () => (fireEvent.pointerDown(field()), field().focus()), false],
  [
    'goes to the box by a shortcut',
    'button',
    () => (fireEvent.keyDown(menuItem(), { key: 'l' }), field().focus()),
    false,
  ],
  ['sees the menu hand the focus back to the box', 'button', () => field().focus(), true],
  ['clicks the transcript', 'button', () => fireEvent.pointerDown(document.querySelector('p')!), true],
  ['picks another session', 'button', () => takeTurn(), false],
  ['moves another chat to the column', 'button', () => (mainThreadId = 'other'), false],
])('someone who %s', async (_name, focused, meanwhile, takesFocus) => {
  document.querySelector<HTMLElement>(focused)!.focus();
  let answer!: (chat: string) => void;
  const opening = openLateChat(threads, 'parent', new Promise<string>((resolve) => (answer = resolve)));
  meanwhile();
  await new Promise((resolve) => setTimeout(resolve));
  answer('late');
  expect(await opening).toEqual({ chat: 'late', takesFocus });
});
