import { attachPhoto, click, deferBridge, draftField, editRow, request, savedStorage } from './composer-fixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useComposerDrafts } from '../../../store/composer-drafts';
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
