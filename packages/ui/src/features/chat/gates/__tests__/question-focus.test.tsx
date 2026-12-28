/** Where the keyboard goes when a question opens: to the answers, only if it was in that chat or nowhere. */
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { compile } from 'tailwindcss';
import { claimsFor, conversationProps, trackConversationFocus } from '@/lib/conversation-focus';
import { arm, composerDraft, gate, show } from './gate-fixture';

const FORMAT = { question: 'Pick a format', options: [{ label: 'MP4' }, { label: 'GIF' }] };
const TAGS = { question: 'Pick tags', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] };
const ask = (questions: object[]) => show(gate({ questions }, { toolName: 'AskUserQuestion' }));

const field = () => {
  const input = document.createElement('textarea');
  input.setAttribute('data-mf-composer-input', '');
  document.body.append(input);
  input.focus();
  return input;
};
afterEach(() => {
  composerDraft.written = false;
  document.querySelectorAll('body > textarea, body > button').forEach((element) => element.remove());
});

it('moves from an empty message box to the first answer and back on a letter', () => {
  const input = field();
  ask([FORMAT]);
  const first = screen.getByRole('radio', { name: 'MP4' });
  expect(first).toHaveFocus();

  fireEvent.keyDown(first, { key: 'a' });
  expect(input).toHaveFocus();
});

describe('with another chat beside the one that asks', () => {
  const box = (name: string) => <textarea aria-label={name} data-mf-composer-input="" />;
  const beside = (asks: 'column' | 'tab', before: () => void) => {
    onTestFinished(trackConversationFocus());
    const question = gate({ questions: [FORMAT] }, { toolName: 'AskUserQuestion' });
    const view = show(undefined, 0, (thread) => (
      <>
        <div data-chat-column {...conversationProps('main')}>
          {box('main')}
          {asks === 'column' && thread}
        </div>
        <div data-conversation-tab="active" {...conversationProps('aside')}>
          {box('aside')}
          {asks === 'tab' && thread}
        </div>
      </>
    ));
    act(before);
    view.next(question);
    arm();
    return screen.getByRole('radio', { name: 'MP4' });
  };
  const focus = (name: string) => () => screen.getByRole('textbox', { name }).focus();
  const leave = (name: string) => () => {
    focus(name)();
    (document.activeElement as HTMLElement).blur();
  };

  it.each([
    ['column', 'aside'],
    ['tab', 'main'],
  ] as const)('leaves the keyboard in the other chat’s empty message box (asks: %s)', (asks, other) => {
    beside(asks, focus(other));
    expect(screen.getByRole('textbox', { name: other })).toHaveFocus();
  });

  it.each([
    ['takes it from its own empty message box', 'tab', focus('aside'), true],
    ['takes it from nowhere when this chat was the last used', 'tab', leave('aside'), true],
    ['leaves it nowhere when the other chat was the last used', 'tab', leave('main'), false],
    [
      'takes it from nowhere when the chat last used has left the screen',
      'column',
      claimsFor('gone').onFocusCapture,
      true,
    ],
    ['takes it from nowhere when no chat was used yet and this one is in the column', 'column', () => {}, true],
    ['leaves it nowhere when no chat was used yet and this one is in the workspace', 'tab', () => {}, false],
  ] as const)('%s', (_when, asks, before, takes) => {
    const answer = beside(asks, before);
    expect(document.activeElement === answer).toBe(takes);
  });
});

it.each([
  ['shows', 'without', false],
  ['hides', 'with', true],
] as const)('%s shortcuts on a focused question %s a draft', async (_, _when, written) => {
  composerDraft.written = written;
  ask([FORMAT]);
  screen.getByRole('radio', { name: 'MP4' }).focus();
  const card = screen.getByTestId('chat-question-gate');
  const { build } = await compile('@tailwind utilities;');
  const sheet = document.createElement('style');
  sheet.textContent = build([...card.classList]);
  card.append(sheet);

  for (const digit of ['1', '2']) {
    const shortcut = screen.getByText(digit);
    if (written) expect(shortcut).not.toBeVisible();
    else expect(shortcut).toBeVisible();
  }
});

it('stays with a message being written, and with anything else that has it', () => {
  composerDraft.written = true;
  const input = field();
  const view = ask([FORMAT]);
  expect(input).toHaveFocus();
  view.next(undefined);

  composerDraft.written = false;
  const other = document.createElement('button');
  document.body.append(other);
  other.focus();
  view.next(gate({ questions: [TAGS] }, { toolName: 'AskUserQuestion', id: 'r2' }));
  arm();
  expect(other).toHaveFocus();
});
