/** A send waits while the comments look at their files again: it goes out only for the message it was pressed on. */
import {
  aui,
  flush,
  fill,
  mount,
  openDraft,
  prompts,
  send,
  switchTo,
  text,
  toast,
} from '../../../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { resetNewThreadDraft } from '@/features/sessions/new-thread/reset-new-thread-draft';

const check = vi.hoisted(() => ({ finish: () => {} }));
vi.mock('@/features/review/use-place-draft-notes', () => ({
  usePlaceDraftNotes: () => {},
  checkDraftNotes: () => new Promise<void>((resolve) => (check.finish = resolve)),
}));

let draft: string;
beforeEach(async () => {
  mount();
  draft = await openDraft();
  await fill(draft);
  await send();
  expect(prompts()).toEqual([]);
});
const checked = async () => {
  await act(async () => check.finish());
  await flush();
};

it('sends the message with its comments once they were checked', async () => {
  await checked();
  expect(prompts()).toEqual([expect.stringMatching(/quoted[^]*const x[^]*why/)]);
  expect(text()).toBe('');
});

it.each<[string, () => Promise<unknown>]>([
  ['another session was opened', () => switchTo('chat-9')],
  [
    'New was pressed, which clears the comments',
    async () => {
      act(() => resetNewThreadDraft(draft));
      await act(async () => void (await aui().threads.switchToNewThread()));
    },
  ],
])('sends nothing and keeps the message when %s meanwhile', async (_what, leave) => {
  await leave();
  await checked();
  expect(prompts()).toEqual([]);
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t send your message', {
    description: 'You left the chat. It is still in the message box.',
  });
  await switchTo(draft);
  expect(text()).toBe('compare @Prior');
});
