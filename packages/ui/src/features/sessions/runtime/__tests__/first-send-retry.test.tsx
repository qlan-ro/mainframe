/** A failed first message has two remedies in its notice, Send now and Edit; only one of them may take it. */
import {
  contentOf,
  EMPTY,
  fill,
  flush,
  mount,
  notices,
  openDraft,
  press,
  prompt,
  promptRequests,
  prompts,
  refusal,
  region,
  send,
  type,
  UNCONFIRMED,
  unsent,
} from './sessions-runtime-fixture';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { unarchiveNativeSession } from '@/lib/api/chats';

const ARCHIVED = refusal('Archived', { remedy: 'unarchive_native_session', neverDelivered: true });
const MAYBE_SENT = 'May not have been sent: ';

async function failFirst(error: unknown = refusal('No')) {
  mount();
  const id = await openDraft();
  await fill(id);
  prompt.mockRejectedValueOnce(error);
  await send();
  return id;
}
const notice = (action: string) => within(notices()[0]!).getByTestId(`composer-unsent-${action}`);
/** Presses in one go, before any repaint. */
const pressAll = async (...buttons: HTMLElement[]) => {
  await act(async () => buttons.forEach((button) => fireEvent.click(button)));
  await flush();
};

it.each<[string, object, number]>([
  ['retry', refusal('No'), 0],
  ['unarchive from composer', ARCHIVED, 1],
])(
  '%s sends the whole message, once however often it is pressed, and takes the notice along',
  async (which, error, n) => {
    const id = await failFirst(error);
    const button =
      which === 'unarchive from composer'
        ? screen.getByRole('button', { name: 'Unarchive and send' })
        : notice('retry');
    await pressAll(button, button);
    expect(unarchiveNativeSession).toHaveBeenCalledTimes(n);
    const [first, retried] = promptRequests();
    expect(promptRequests()).toHaveLength(2);
    expect(prompts()[1]).toBe(prompts()[0]);
    expect(retried!.idempotencyKey).toBe(first!.idempotencyKey);
    expect(JSON.stringify(retried!._meta)).toMatch(/up-0.*up-1/);
    expect(notices()).toEqual([]);
    expect(unsent()).toEqual([]);
    expect(contentOf(id)).toEqual(EMPTY);
  },
);

it('keeps a later failed message until one retry from the composer succeeds', async () => {
  mount();
  await openDraft();
  await type('first');
  await send();
  prompt.mockRejectedValueOnce(UNCONFIRMED);
  await type('second');
  await send();
  expect(unsent()).toHaveLength(1);
  await pressAll(notice('retry'), notice('retry'));
  expect(unsent()).toEqual([]);
  expect(prompts()).toEqual(['first', 'second', 'second']);
});

it.each(['restore', 'discard'])('a Retry on its way takes the notice, and a stale %s does nothing', async (action) => {
  const id = await failFirst();
  let accept!: (value: object) => void;
  prompt.mockReturnValueOnce(new Promise((resolve) => (accept = resolve)));
  await pressAll(notice('retry'), notice(action));
  expect(notices()).toEqual([]);
  expect(unsent()).toHaveLength(1);
  expect(contentOf(id)).toEqual(EMPTY);
  await act(async () => accept({ messageId: 'message:0:top:retried' }));
  await flush();
  expect(prompts()).toHaveLength(2);
  expect(unsent()).toEqual([]);
});

it.each([
  ['restore', 'compare @Prior'],
  ['discard', ''],
])('%s takes the failed message off the transcript, and a stale Retry does nothing', async (action, text) => {
  const id = await failFirst();
  await pressAll(notice(action), notice('retry'));
  expect(prompts()).toHaveLength(1);
  expect(contentOf(id).text).toBe(text);
  expect(screen.queryByTestId('chat-user-message-retry')).toBeNull();
});

it.each<[string, object, () => void]>([
  ['may have gone out', refusal('No'), () => void prompt.mockRejectedValueOnce(UNCONFIRMED)],
  [
    'fails before writing, after a first try that may have gone out',
    UNCONFIRMED,
    () => void prompt.mockRejectedValueOnce(new NotSentError('connection closed')),
  ],
])('gives the notice back with everything, still unsure, when a Retry %s', async (_how, first, failRetry) => {
  const id = await failFirst(first);
  failRetry();
  await pressAll(notice('retry'));
  expect(notices()[0]).toHaveTextContent(MAYBE_SENT);
  await press('restore');
  expect(contentOf(id).items.flatMap(({ note }) => note || [])).toEqual(['earlier', 'why', 'sketch']);
  expect(screen.queryByTestId('chat-user-message-retry')).toBeNull();
});

it('a failure shows once, above the field and not in the transcript, until it goes through', async () => {
  const { showChat } = mount();
  await openDraft();
  await type('first');
  prompt.mockRejectedValueOnce(refusal('No'));
  await send();
  await showChat();
  const column = region('chat column');
  const retryThere = () => column.getByTestId('composer-unsent-retry');
  const expectOneOfEach = () => {
    expect(notices('chat column')).toHaveLength(1);
    expect(column.queryByTestId('chat-user-message-send-failed')).toBeNull();
    expect(column.getAllByText('first')).toHaveLength(1);
  };
  expectOneOfEach();
  // Nothing was sent, so there is no turn and nothing that says it works.
  expect(column.queryByTestId(/^chat-work-header-/)).toBeNull();
  expect(column.queryByTestId('chat-turn-status')).toBeNull();

  prompt.mockRejectedValueOnce(refusal('Still no'));
  await pressAll(retryThere());
  expectOneOfEach();
  expect(notices('chat column')[0]).toHaveTextContent('Still no');

  await pressAll(retryThere(), retryThere());
  expect(prompts()).toEqual(['first', 'first', 'first']);
  expect(notices('chat column')).toEqual([]);
  expect(column.queryByTestId('chat-user-message-send-failed')).toBeNull();
  expect(column.getAllByText('first')).toHaveLength(1);
});
