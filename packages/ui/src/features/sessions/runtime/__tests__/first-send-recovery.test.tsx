/** A draft's first message that did not go out (C14): the notice, and what Restore brings back. */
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
  prompts,
  refusal,
  region,
  send,
  SETUP,
  text,
  toast,
  type,
  unsent,
} from './sessions-runtime-fixture';
import { act, fireEvent, render, within } from '@testing-library/react';
import { LeftMessages } from '@/features/chat/composer/unsent/UnsentNotices';
import { expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { sessionReferencesFor, useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { trackCheckout } from '@/features/git/pending-checkouts';
import { uploadAttachments } from '@/lib/api/attachments';
import { applySetupConfig } from '@/lib/daemon/acp-session-config';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { moveDraft } from '../../new-thread/move-draft';
import { chatControllerRegistry } from '../chat-controller-registry';
import { getDraftConfig, setDraftConfig } from '../draft-config';

const create = vi.mocked(createAcpSession);
const upload = vi.mocked(uploadAttachments);
const quote = (id: string, text: string, liveText: string) =>
  act(() => useComposerSegments.getState().append(id, { quote: text, liveText }));
const failCreate = (error: unknown = new Error('no')) => void create.mockRejectedValueOnce(error);
const failPrompt = (error: unknown = refusal('No')) => void prompt.mockRejectedValueOnce(error);
const NOT_SENT = 'Your message wasn’t sent.';
const MAYBE_SENT = 'Your message may not have been sent.';

it.each<[string, () => void, string, string]>([
  [
    'creating the session is not authorized',
    () => failCreate(Object.assign(new Error('Unauthorized'), { status: 401 })),
    NOT_SENT,
    'Not authorized on this daemon. Re-pair it from the daemon menu, then send again.',
  ],
  [
    'the daemon is unreachable',
    () => failCreate(new TypeError('Failed to fetch')),
    NOT_SENT,
    'The daemon is unreachable. Check the connection, then send again.',
  ],
  [
    'the provider refuses',
    () => failCreate(new Error('Provider refused creation')),
    NOT_SENT,
    'Provider refused creation',
  ],
  [
    'an upload fails before the prompt',
    () => void upload.mockRejectedValueOnce({ code: -32000, message: 'connection closed' }),
    NOT_SENT,
    'The connection to the daemon was lost.',
  ],
  [
    'the prompt is never written',
    () => failPrompt(new NotSentError('connection closed')),
    NOT_SENT,
    'The connection to the daemon was lost.',
  ],
  ['the prompt is refused', () => failPrompt(refusal('Chat c1 not running')), NOT_SENT, 'The session is not running.'],
  [
    'the prompt is unreadable',
    () => failPrompt({ code: -32602, message: 'invalid params' }),
    NOT_SENT,
    'The daemon could not read the message.',
  ],
  ['the agent may have seen it', () => failPrompt(refusal('The turn failed', {})), MAYBE_SENT, 'The turn failed'],
])(
  'a failed first message says so once, with the reason, when %s; only the user sends it again',
  async (_when, fail, title, reason) => {
    mount();
    const id = await openDraft();
    await fill(id);
    await type('first');
    fail();
    await send();
    expect(contentOf(id)).toEqual(EMPTY);
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toHaveTextContent(title === NOT_SENT ? 'Not sent: ' : 'May not have been sent: ');
    // The reason goes on after the colon there, and starts its own line in the toast.
    const why = within(notices()[0]!).getByTestId('composer-unsent-reason').textContent;
    expect(why.toLowerCase()).toBe(reason.toLowerCase());
    expect(toast.error.mock.calls).toEqual([[title, { description: reason }]]);
    expect(prompt.mock.calls.length).toBeLessThanOrEqual(1);

    await press('restore');
    expect(text()).toBe('first');
    expect(notices()).toEqual([]);
    prompt.mockClear();
    await send();
    expect(prompts()).toHaveLength(1);
    expect(prompts()[0]).toContain(
      '\n\nopening\n\n> first quote\n\nearlier\n\n> quoted\n\nfirst\n\n**Code annotations**\n\n',
    );
    expect(unsent()).toEqual([]);
  },
);

it.each([
  ['creating the session', failCreate, 2],
  ['the first prompt', failPrompt, 1],
])('every part of the draft is restored when %s fails, and its row goes', async (_what, fail, creates) => {
  mount();
  const id = await openDraft();
  await fill(id);
  const before = contentOf(id);
  fail();
  await send();
  expect(unsent()[0]!.chat).toBe(chatControllerRegistry.get(id)!.getDaemonId());
  expect(notices()).toHaveLength(1);
  await press('restore');
  expect(contentOf(id)).toEqual(before);
  expect(notices()).toEqual([]);
  await send();
  expect(new Set(prompts()).size).toBe(1);
  expect(createAcpSession).toHaveBeenCalledTimes(creates);
});

function switchBranch() {
  let settle!: (switched: boolean) => void;
  void trackCheckout('p1', () => new Promise<boolean>((resolve) => (settle = resolve)));
  return async (switched: boolean) => {
    await act(async () => settle(switched));
    await flush();
  };
}

it('a first message waits for the branch still being switched, and is not sent when that fails', async () => {
  mount();
  await openDraft();
  const fails = switchBranch();
  await type('first');
  await send();
  expect(create).not.toHaveBeenCalled();
  await fails(false);
  expect(notices()[0]).toHaveTextContent('Not sent: the branch wasn’t switched, so the session didn’t start.');
  expect(create).not.toHaveBeenCalled();

  const succeeds = switchBranch();
  await press('restore');
  await send();
  expect(create).not.toHaveBeenCalled();
  await succeeds(true);
  expect(create).toHaveBeenCalledTimes(1);
  expect(prompts()).toEqual(['first']);
});

it('a retry on the session already created waits for the branch too', async () => {
  mount();
  await openDraft();
  vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('no'));
  await type('first');
  await send();
  expect(create).toHaveBeenCalledTimes(1);
  const settle = switchBranch();
  await press('restore');
  await send();
  expect(prompts()).toEqual([]);
  await settle(true);
  expect(prompts()).toEqual(['first']);
  expect(create).toHaveBeenCalledTimes(1);
});

it.each([
  ['for a worktree does not wait', {}, ['first']],
  ['of a temporary session waits, whatever worktree it still holds,', { temporary: true }, []],
])('a first message %s for the branch of the project folder', async (_what, cfg, sentAtOnce) => {
  mount();
  const id = await openDraft();
  act(() => setDraftConfig(id, { ...SETUP, worktreePath: '/w/x', branchName: 'feat/x', ...cfg }));
  const settle = switchBranch();
  await type('first');
  await send();
  expect(prompts()).toEqual(sentAtOnce);
  await settle(true);
  expect(prompts()).toEqual(['first']);
});

it('the message is left to copy, quotes included, where nothing can be sent, and is restored above what was written since', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  mount();
  const id = await openDraft();
  await fill(id);
  failCreate();
  await send();
  const left = render(<LeftMessages chatId={unsent()[0]!.chat} />);
  await act(async () => fireEvent.click(within(left.container).getByTestId('composer-unsent-copy')));
  left.unmount();
  const copied = '> first quote\n\nearlier\n\n> quoted\n\ncompare @Prior';
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`opening\n\n${copied}`);
  expect(notices()).toHaveLength(1);

  quote(id, 'later quote', 'typed before');
  await type('about it');
  act(() =>
    useDraftContent
      .getState()
      .add(id, [{ kind: 'code', filePath: 'b.ts', startLine: 1, endLine: 1, note: 'new', lineContent: 'b' }]),
  );
  await press('restore');
  expect(draftItemsOf(id).map(({ note }) => note)).toEqual(['why', 'sketch', 'new']);
  await send();
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).toContain(
    `${copied.replace('@Prior', '@session[Prior]')}\n\ntyped before\n\n> later quote\n\nabout it`,
  );
});

it('a restored mention stays on its own session when its label now names another', async () => {
  mount();
  const id = await openDraft();
  failCreate();
  act(() => useSessionReferences.getState().record(id, 'Prior', '/logs/one.jsonl'));
  quote(id, 'q', 'first @Prior');
  await type('see @Prior');
  await send();
  act(() => useSessionReferences.getState().record(id, 'Prior', '/logs/two.jsonl'));
  await type('and @Prior');
  await press('restore');
  expect(text()).toBe('see @Prior (2)\n\nand @Prior');
  expect(useComposerSegments.getState().byThread[id]?.committed[0]?.text).toBe('first @Prior (2)');
  expect(Object.fromEntries(sessionReferencesFor(id))).toEqual({
    Prior: '/logs/two.jsonl',
    'Prior (2)': '/logs/one.jsonl',
  });
});

it('several failed messages are listed in order, each restored or discarded on its own', async () => {
  mount();
  await openDraft();
  for (const message of ['one', 'two', 'three']) {
    failCreate(new Error(message));
    await type(message);
    await send();
  }
  const reasons = () => notices().map((n) => within(n).getByTestId('composer-unsent-reason').textContent);
  expect(reasons()).toEqual(['One', 'Two', 'Three']);
  await press('discard', 1);
  expect(reasons()).toEqual(['One', 'Three']);
  expect(text()).toBe('');
  await press('restore', 1);
  await press('restore', 0);
  expect(text()).toBe('one\n\nthree');
});

it('Restore after a move to another project leaves behind what belongs to the old one, and Undo goes back to it', async () => {
  const { showChat } = mount();
  const id = await openDraft();
  await fill(id);
  const before = contentOf(id);
  const portable = { ...before, items: [], references: {} };
  const moved = { ...SETUP, projectId: 'p2' };
  const move = () => act(() => moveDraft(id, SETUP, moved, () => setDraftConfig(id, moved)));
  failCreate();
  await send();
  move();
  await showChat();
  await act(async () => fireEvent.click(region('chat column').getByTestId('composer-unsent-restore')));
  await flush();
  expect(contentOf(id)).toEqual(portable);
  expect(toast.info.mock.calls).toEqual([
    ['Draft changed', expect.objectContaining({ description: 'Removed 1 capture, 1 code note and 1 session mention' })],
  ]);
  const { action } = toast.info.mock.lastCall![1] as { action: { onClick: () => void } };
  await act(async () => action.onClick());
  expect(getDraftConfig(id)).toEqual(SETUP);
  expect(contentOf(id)).toEqual(before);

  move();
  expect(contentOf(id)).toEqual(portable);
  await send();
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).toMatch(/quoted\n\ncompare @Prior/);
  expect(prompts()[0]).not.toMatch(/sketch|Referenced session|const x/);
  expect(upload.mock.lastCall?.[2]).toHaveLength(1);
});
