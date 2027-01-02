import { answer, gate, voice, attachPhoto, click, deferBridge, draftField, editRow, request } from './composer-fixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import { expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../../lib/api';
import { setComposerQuote } from '../../../store/composer-quote';
import { useTakenBack } from '../../../store/taken-back';
import { OpenedConversation } from '../../conversations/OpenedConversation';
import { Composer } from '../Composer';
import { KeyboardDock } from '../KeyboardDock';
import { EmbeddedComposer } from './EmbeddedComposer';

const avoiding = (container: HTMLElement) => container.querySelectorAll('[data-keyboard-avoiding="padding"]');

it.each([
  { name: 'inside the chat dock', ui: () => <KeyboardDock>{<EmbeddedComposer chatId="garden" />}</KeyboardDock> },
  { name: 'on its own', ui: () => <Composer draftKey="[]" chatId="garden" onSend={() => {}} /> },
])('lifts the composer above the keyboard exactly once $name', ({ ui }) => {
  const { container } = render(ui());
  expect(avoiding(container)).toHaveLength(1);
  expect(avoiding(container)[0]).toContainElement(draftField());
});

async function writeDraft() {
  render(<EmbeddedComposer chatId="garden" />);
  fireEvent.change(draftField(), { target: { value: 'Half-written note' } });
  act(() => setComposerQuote('garden', 'The frost came early'));
  await attachPhoto();
}

function expectDraft(text: string) {
  expect(screen.queryByTestId('composer-cancel-edit')).toBeNull();
  expect(draftField()).toHaveValue(text);
  expect(screen.getByTestId('composer-quote-pill').textContent).toContain('The frost came early');
  expect(screen.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
}

it('sets the draft, its quote and its image aside while a queued message is edited', async () => {
  await writeDraft();
  editRow(2);
  expect(draftField()).toHaveValue('Repot the basil');
  expect(screen.queryByTestId('composer-quote-pill')).toBeNull();
  expect(screen.queryByTestId('composer-thumbs')).toBeNull();
});

it.each([
  { name: 'cancelling', end: () => fireEvent.click(screen.getByTestId('composer-cancel-edit')) },
  { name: 'saving', end: () => click('Save edit') },
  {
    name: 'removing the edited message',
    end: () => {
      click('Show queued messages');
      fireEvent.click(screen.getByRole('button', { name: /^Queued message 2,/ }));
      click('Remove queued message 2');
    },
  },
  {
    name: 'switching to another message and cancelling',
    end: () => {
      editRow(1);
      answer('Discard');
      expect(draftField()).toHaveValue('Water the ferns');
      fireEvent.click(screen.getByTestId('composer-cancel-edit'));
    },
  },
])('gives the draft back after $name', async ({ end }) => {
  await writeDraft();
  editRow(2);
  fireEvent.change(draftField(), { target: { value: 'Repot the basil and the mint' } });
  end();
  await waitFor(() => expectDraft('Half-written note'));
});

it.each([
  { action: 'Edit', button: 'Edit queued message 1' },
  { action: 'Copy', button: 'Copy queued message 1 to composer' },
])('$action on another message leaves an unsaved edit open until it is given up', async ({ action, button }) => {
  await writeDraft();
  editRow(2);
  fireEvent.change(draftField(), { target: { value: 'Repot the basil and the mint' } });
  click('Show queued messages');
  click(button);
  expect(draftField()).toHaveValue('Repot the basil and the mint');
  answer('Discard');
  if (action === 'Edit') expect(draftField()).toHaveValue('Water the ferns');
  else await waitFor(() => expectDraft('Half-written note\n\nWater the ferns'));
});

it('keeps editing after a failed save and still gives the draft back afterwards', async () => {
  request.mockResolvedValueOnce(false);
  await writeDraft();
  editRow(2);
  click('Save edit');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Queued edit failed', expect.any(String)));
  expect(draftField()).toHaveValue('Repot the basil');
  fireEvent.click(screen.getByTestId('composer-cancel-edit'));
  expectDraft('Half-written note');
});

it('keeps both the draft and the edit when the queued message was already sent', async () => {
  request.mockRejectedValueOnce(new ApiRequestError('Gone', [], 409, 'queued_message_gone'));
  await writeDraft();
  editRow(2);
  click('Save edit');
  await waitFor(() => expectDraft('Half-written note\n\nRepot the basil'));
});

const gone = () => {
  throw new ApiRequestError('Gone', [], 409, 'queued_message_gone');
};

it.each([
  {
    name: 'typing after saving keeps the newer words',
    during: () => fireEvent.change(draftField(), { target: { value: 'Repot the basil, then mulch' } }),
    outcome: () => true,
    still: 'Repot the basil, then mulch',
  },
  {
    name: 'switching rows keeps the new edit',
    during: () => editRow(1),
    outcome: () => true,
    still: 'Water the ferns',
  },
  {
    name: 're-entering the same row keeps it open',
    during: () => {
      fireEvent.click(screen.getByTestId('composer-cancel-edit'));
      editRow(2);
    },
    outcome: () => true,
    still: 'Repot the basil',
  },
  { name: 'a failure after switching rows', during: () => editRow(1), outcome: () => false, still: 'Water the ferns' },
  {
    name: 'an already-sent reply after switching rows',
    during: () => editRow(1),
    outcome: gone,
    still: 'Water the ferns',
  },
])('a late save reply leaves the open edit alone: $name', async ({ during, outcome, still }) => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  click('Save edit');
  during();
  await settle(outcome);
  expect(screen.getByTestId('composer-cancel-edit')).toBeTruthy();
  expect(draftField()).toHaveValue(still);
  fireEvent.click(screen.getByTestId('composer-cancel-edit'));
  await waitFor(() => expectDraft('Half-written note'));
});

it('asks before dropping the removal of a quote that was saved', async () => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  act(() => setComposerQuote('garden', 'Mint spreads'));
  click('Save edit');
  fireEvent.click(screen.getByTestId('composer-cancel-quote'));
  await settle(() => true);
  editRow(1);
  expect(draftField()).toHaveValue('Repot the basil');
  answer('Discard');
  expect(draftField()).toHaveValue('Water the ferns');
});

it('asks before dropping words that were put back while the save was out', async () => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  fireEvent.change(draftField(), { target: { value: 'Repot the mint' } });
  click('Save edit');
  fireEvent.change(draftField(), { target: { value: 'Repot the basil' } });
  await settle(() => true);
  editRow(1);
  expect(draftField()).toHaveValue('Repot the basil');
  answer('Discard');
  expect(draftField()).toHaveValue('Water the ferns');
});

it('closes the edit when the reply arrives for an untouched save', async () => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  click('Save edit');
  expect(screen.getByTestId('composer-cancel-edit')).toBeTruthy();
  await settle(() => true);
  await waitFor(() => expectDraft('Half-written note'));
  expect(request).toHaveBeenCalledWith(
    'garden',
    expect.objectContaining({ type: 'edit-queued', messageId: 'queued-2' }),
  );
});

it('names the bot in the reply prompt only inside a bot thread', () => {
  const plain = render(<EmbeddedComposer chatId="garden" />);
  expect(draftField()).toHaveAttribute('placeholder', 'Reply to Mainframe…');
  plain.unmount();
  render(
    <OpenedConversation.Provider
      value={{ bot: { name: 'Iris', face: 'dash' }, title: 'Home · Iris', subtitle: 'Garden' }}
    >
      <EmbeddedComposer chatId="garden" />
    </OpenedConversation.Provider>,
  );
  expect(draftField()).toHaveAttribute('placeholder', 'Reply to Iris…');
});

it('keeps a focused draft visible through successive requests', () => {
  const { rerender } = render(<EmbeddedComposer chatId="garden" />);
  fireEvent.focus(draftField());
  for (const pending of [true, false, true]) {
    gate.pending = pending;
    rerender(<EmbeddedComposer chatId="garden" />);
    expect(draftField()).toBeVisible();
  }
});

it('keeps voice controls available when a request replaces the draft', () => {
  voice.panel = <button>End call</button>;
  gate.pending = true;
  render(<EmbeddedComposer chatId="garden" />);
  expect(draftField()).not.toBeVisible();
  expect(screen.getByText('End call')).toBeVisible();
});

it.each([
  { name: 'gives the keyboard back to someone who was writing', writing: true },
  { name: 'leaves the keyboard down for someone who was reading', writing: false },
])('after a picture is added, $name', async ({ writing }) => {
  render(<EmbeddedComposer chatId="garden" />);
  if (writing) act(() => draftField().focus());
  await attachPhoto(() => draftField().blur());
  if (writing) await waitFor(() => expect(draftField()).toHaveFocus());
  else await expect(waitFor(() => expect(draftField()).toHaveFocus(), { timeout: 200 })).rejects.toThrow();
});

it('brings the keyboard up under a new quote', async () => {
  render(<EmbeddedComposer chatId="garden" />);
  act(() => setComposerQuote('garden', 'The frost came early'));
  await waitFor(() => expect(draftField()).toHaveFocus());
});

it.each([
  { name: 'puts a message taken back below the draft', removed: true, text: 'Half-written note\n\nMist the orchids' },
  { name: 'leaves the draft alone when the agent had read it', removed: false, text: 'Half-written note' },
])('$name', async ({ removed, text }) => {
  await writeDraft();
  request.mockResolvedValueOnce(removed);
  await act(async () =>
    useTakenBack.setState({ message: { chatId: 'garden', messageId: 'm1', content: 'Mist the orchids' } }),
  );
  expect(request).toHaveBeenCalledWith('garden', { type: 'remove-queued', chatId: 'garden', messageId: 'm1' });
  expectDraft(text);
  expect(vi.mocked(Alert.alert).mock.calls.map(([title]) => title)).toEqual(
    removed ? [] : ['Could not take the message back'],
  );
});
