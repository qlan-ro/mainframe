/** A session's bots load after its composer, which then swaps its plain field for the one with bot chips. */
import { beforeEach, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getSelection } from 'lexical';
import { BotMentionProvider } from '../bot-mentions';
import { editorOf, fieldText, findField, setFieldMode, typeInto } from './composer-field-driver';

const FINCH = { id: 'finch-id', name: 'Finch', shared: false, face: 'dash' } as const;
const SCOPE = { workerId: 'local', projectId: 'p' };

beforeEach(() => setFieldMode('textarea'));

/** Lexical focuses its field by placing the caret, which jsdom doesn't turn into DOM focus. */
const hasCaret = (field: HTMLElement) =>
  editorOf(field)!
    .getEditorState()
    .read(() => $getSelection() !== null);

it('keeps what is typed, and the field’s focus, when the project’s bots load late', async () => {
  const tree = (off: boolean) => (
    <BotMentionProvider
      scope={SCOPE}
      bots={[FINCH]}
      off={off}
      note={() => 'Only your question goes to the bot.'}
      onConsult={vi.fn()}
    >
      <Harness />
    </BotMentionProvider>
  );
  const { rerender } = render(tree(true));
  const before = await findField();
  act(() => before.focus());
  typeInto(before, 'Hello ');
  rerender(tree(false));
  await waitFor(() => expect(editorOf(screen.getByTestId('chat-composer-input'))).not.toBeNull());
  const field = await findField();
  await waitFor(() => expect(hasCaret(field)).toBe(true));
  expect(fieldText(field)).toBe('Hello ');
  typeInto(field, '@Finch');
  fireEvent.click(await screen.findByTestId('composer-bot-item-finch-id'));
  expect(await screen.findByText('Only your question goes to the bot.')).toBeVisible();
});

it('leaves the focus where the person moved it when the project’s bots load late', async () => {
  const tree = (off: boolean) => (
    <BotMentionProvider scope={SCOPE} bots={[FINCH]} off={off} onConsult={vi.fn()}>
      <Harness />
    </BotMentionProvider>
  );
  const { rerender } = render(tree(true));
  await findField();
  act(() => screen.getByTestId('sidebar-row').focus());
  rerender(tree(false));
  await waitFor(() => expect(editorOf(screen.getByTestId('chat-composer-input'))).not.toBeNull());
  await settle();
  expect(hasCaret(screen.getByTestId('chat-composer-input'))).toBe(false);
  expect(screen.getByTestId('sidebar-row')).toHaveFocus();
});
