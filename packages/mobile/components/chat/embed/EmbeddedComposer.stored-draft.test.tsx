import { attachPhoto, click, deferBridge, draftField, editRow, request, savedStorage, voice } from './composer-fixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import { useChatsStore } from '../../../store/chats';
import { composerDraftKey, useComposerDrafts } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';
import { EmbeddedComposer } from './EmbeddedComposer';

const openChat = (chatId = 'garden', serverId = 'north') => {
  useServersStore.setState({ activeId: serverId });
  return render(<EmbeddedComposer chatId={chatId} />);
};

it('keeps unsent text and photos per worker and chat, and clears them after a send', async () => {
  const first = openChat();
  fireEvent.change(draftField(), { target: { value: 'Save the seeds' } });
  await attachPhoto();
  first.unmount();
  for (const [chatId, serverId] of [
    ['garden', 'south'],
    ['orchard', 'north'],
  ]) {
    const other = openChat(chatId, serverId);
    expect(draftField()).toHaveValue('');
    expect(screen.queryByTestId('composer-thumbs')).toBeNull();
    other.unmount();
  }
  const restored = openChat();
  expect(draftField()).toHaveValue('Save the seeds');
  expect(screen.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
  click('Send');
  await waitFor(() => expect(draftField()).toHaveValue(''));
  restored.unmount();
  openChat();
  expect(draftField()).toHaveValue('');
  expect(screen.queryByTestId('composer-thumbs')).toBeNull();
});

it('keeps the draft, not the queued edit, when the chat is left mid-edit', () => {
  const first = openChat();
  fireEvent.change(draftField(), { target: { value: 'Half-written note' } });
  editRow(2);
  fireEvent.change(draftField(), { target: { value: 'Repot the basil and the mint' } });
  first.unmount();
  openChat();
  expect(draftField()).toHaveValue('Half-written note');
});

it.each([
  { name: 'clears the draft once it is confirmed', confirmed: true, left: '' },
  { name: 'keeps the draft when it fails', confirmed: false, left: 'Save the seeds' },
])('a send left behind cannot go out twice and $name', async ({ confirmed, left }) => {
  const settle = deferBridge();
  const first = openChat();
  fireEvent.change(draftField(), { target: { value: 'Save the seeds' } });
  click('Send');
  first.unmount();
  openChat();
  click('Send');
  expect(request).toHaveBeenCalledOnce();
  await settle(() => confirmed);
  if (!confirmed) click('Edit');
  expect(draftField()).toHaveValue(left);
});

it('restores text after a restart, and forgets it when its worker is removed', async () => {
  const first = openChat();
  fireEvent.change(draftField(), { target: { value: 'Save the seeds' } });
  await attachPhoto();
  first.unmount();
  const saved = savedStorage.get('composer-drafts')!;
  expect(saved).not.toContain('ZmVybg==');
  useComposerDrafts.setState({ drafts: {} });
  savedStorage.set('composer-drafts', saved);
  await act(async () => useComposerDrafts.persist.rehydrate());
  const restarted = openChat();
  expect(draftField()).toHaveValue('Save the seeds');
  restarted.unmount();

  act(() => useServersStore.getState().removeServer('north'));
  openChat();
  expect(draftField()).toHaveValue('');
});

const sentKeys = () => request.mock.calls.map(([, command]) => (command as { key: string }).key);

it('sends an unanswered message again under its key, and one typed anew under a new key', async () => {
  request.mockRejectedValueOnce(new UnconfirmedSend());
  openChat();
  fireEvent.change(draftField(), { target: { value: 'yes' } });
  click('Send');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Not confirmed', expect.any(String)));
  click('Send');
  await waitFor(() => expect(draftField()).toHaveValue(''));
  fireEvent.change(draftField(), { target: { value: 'yes' } });
  click('Send');
  await waitFor(() => expect(draftField()).toHaveValue(''));
  const [first, again, anew] = sentKeys();
  expect(again).toBe(first);
  expect(anew).not.toBe(first);
});

it.each([
  { name: 'unchanged, past voice and under its key', edit: undefined, aloud: [] },
  { name: 'edited, through voice', edit: 'yes, both', aloud: [['yes, both']] },
])('sends an unanswered message again while voice is on: $name', async ({ edit, aloud }) => {
  request.mockRejectedValueOnce(new UnconfirmedSend());
  openChat();
  fireEvent.change(draftField(), { target: { value: 'yes' } });
  click('Send');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Not confirmed', expect.any(String)));
  voice.send.mockClear().mockReturnValue(true);
  if (edit) {
    click('Edit');
    fireEvent.change(draftField(), { target: { value: edit } });
    click('Send');
  } else click('Send now');
  await waitFor(() => expect(screen.queryByTestId('composer-unsent')).toBeNull());
  await waitFor(() => expect(draftField()).toHaveValue(''));
  expect(voice.send.mock.calls).toEqual(aloud);
  expect(request).toHaveBeenCalledTimes(edit ? 1 : 2);
  expect(new Set(sentKeys()).size).toBe(1);
  if (!edit) expect(voice.expect).toHaveBeenLastCalledWith('yes');
});

it('says once, in the chat it belongs to, that a restored message may have been delivered', () => {
  const key = composerDraftKey('north', 'garden');
  useComposerDrafts.setState({ notices: { [key]: { unconfirmed: true } } });
  openChat('orchard').unmount();
  expect(Alert.alert).not.toHaveBeenCalled();
  openChat().unmount();
  openChat();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith('Not confirmed', new UnconfirmedSend().message);
});

it('says that the photos of a message are gone after a restart', () => {
  useComposerDrafts.setState({ notices: { [composerDraftKey('north', 'garden')]: { photosLost: true } } });
  openChat();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith(
    'Photos are gone',
    'The photos of this message are gone. Attach them again before you send it.',
  );
});

const lost = () => {
  throw new UnconfirmedSend();
};

it('puts a failed message back ahead of what was written meanwhile', async () => {
  const settle = deferBridge();
  openChat();
  fireEvent.change(draftField(), { target: { value: 'Save the seeds' } });
  await attachPhoto();
  click('Send');
  fireEvent.change(draftField(), { target: { value: 'And water them' } });
  await settle(lost);
  expect(draftField()).toHaveValue('Save the seeds\n\nAnd water them');
  expect(screen.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
});

it('puts a failed message back with its quote when its composer closed meanwhile', async () => {
  const settle = deferBridge();
  const first = openChat();
  act(() => useComposerQuoteStore.getState().setQuote('The frost came early'));
  click('Send');
  first.unmount();
  openChat();
  await settle(lost);
  expect(screen.getByTestId('composer-unsent')).toHaveTextContent('> The frost came early');
  click('Send now');
  await waitFor(() => expect(screen.queryByTestId('composer-unsent')).toBeNull());
  expect(new Set(sentKeys()).size).toBe(1);
});

it.each([
  { name: 'as it came back', again: false, sameKey: true },
  { name: 'with another quote', again: true, sameKey: false },
])('has a failed quote back as text, and sends it under its key only $name', async ({ again: another, sameKey }) => {
  request.mockRejectedValueOnce(new UnconfirmedSend());
  openChat();
  const quote = (text: string) => act(() => useComposerQuoteStore.getState().setQuote(text));
  quote('The frost came early');
  click('Send');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
  click('Edit');
  expect(draftField()).toHaveValue('> The frost came early');
  expect(screen.queryByTestId('composer-quote-pill')).toBeNull();
  if (another) quote('The beds froze');
  click('Send');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const [first, again] = sentKeys();
  expect(again === first).toBe(sameKey);
});

it('has a failed message back with the session it names, which a later file mention does not become', async () => {
  const src = { id: 'src-chat', title: 'src', status: 'active', updatedAt: '', claudeSessionId: 's' } as Chat;
  useChatsStore.setState({ chats: [src] });
  request.mockRejectedValueOnce(new Error('Offline'));
  openChat();
  fireEvent.change(draftField(), { target: { value: 'See @sr' } });
  fireEvent.click(await screen.findByTestId('context-picker-row-chat-src'));
  click('Send');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Send failed', 'Offline'));
  click('Edit');
  expect(draftField()).toHaveValue('Referenced session @session[src]: /t/src-chat.jsonl\n\nSee @session[src]');
  fireEvent.change(draftField(), { target: { value: 'Read @src/main.rs' } });
  click('Send');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request).toHaveBeenLastCalledWith('garden', expect.objectContaining({ text: 'Read @src/main.rs' }));
});

it('says that a message takes five images instead of sending six', () => {
  const images = Array.from({ length: 6 }, (_, n) => ({
    uri: `file:///${n}.png`,
    base64: 'AA==',
    mediaType: 'image/png',
    name: `${n}.png`,
  }));
  const text = 'Two messages, joined';
  useComposerDrafts.setState({ drafts: { [composerDraftKey('north', 'garden')]: { text, images } } });
  openChat();
  click('Send');
  expect(request).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith('A message takes up to 5 images', expect.any(String));
  expect(draftField()).toHaveValue(text);
});

it('keeps a message that did not go out above the box until it is removed or written on in', async () => {
  request.mockRejectedValue(new Error('Offline'));
  openChat();
  const fail = async (text: string) => {
    fireEvent.change(draftField(), { target: { value: text } });
    click('Send');
    await waitFor(() => expect(screen.getByTestId('composer-unsent')).toHaveTextContent(`${text}Not sent`));
  };
  await fail('Save the seeds');
  expect(draftField()).toHaveValue('');
  click('Remove');
  expect(screen.queryByTestId('composer-unsent')).toBeNull();
  expect(draftField()).toHaveValue('');
  await fail('Save the seeds');
  fireEvent.change(draftField(), { target: { value: 'And water them' } });
  expect(draftField()).toHaveValue('Save the seeds\n\nAnd water them');
});
