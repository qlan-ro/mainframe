/** The ask. What the row stages for the adapter is covered through `chats-remote-adapter.test.ts`. */
import { expect, it } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { requestWorktreeArchiveChoice, useArchivePrompt, type ArchiveChoice } from '../archive-confirm-bridge';

const pending = () => useArchivePrompt.getState().pending;
const answer = (choice: ArchiveChoice) => useArchivePrompt.getState().resolve(choice);

it.each<ArchiveChoice>([{ deleteWorktree: true }, 'cancel'])('asks for the chat and hands over %j', async (choice) => {
  const asked = requestWorktreeArchiveChoice('chat-1', '/wt/c1');
  expect(pending()).toMatchObject({ remoteId: 'chat-1', worktreePath: '/wt/c1' });
  answer(choice);
  expect(pending()).toBeNull();
  expect(await asked).toEqual(choice);
  expect(() => answer(choice)).not.toThrow();
});

it.each([
  [undefined, 'cancel'],
  ['den', { deleteWorktree: false }],
])('when another worker opens, an ask about a session on %s ends with %j', async (workerId, outcome) => {
  const before = getActiveDaemon();
  const asked = requestWorktreeArchiveChoice('chat-1', '/wt/c1', workerId);
  setActiveDaemon({ ...before, id: 'studio' });
  answer({ deleteWorktree: false });
  setActiveDaemon(before);
  expect(await asked).toEqual(outcome);
});

it('cancels the first ask when a second one replaces it', async () => {
  const first = requestWorktreeArchiveChoice('chat-1', '/wt/c1');
  const second = requestWorktreeArchiveChoice('chat-2', '/wt/c1');
  expect(await first).toBe('cancel');
  expect(pending()).toMatchObject({ remoteId: 'chat-2', worktreePath: '/wt/c1' });
  answer({ deleteWorktree: false });
  expect(await second).toEqual({ deleteWorktree: false });
});
