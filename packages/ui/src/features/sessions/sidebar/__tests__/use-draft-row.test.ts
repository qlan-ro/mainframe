// @vitest-environment jsdom
/** useDraftRow over the real coordinator and stores; only the thread list and REST are doubles. */
import { useEffect } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { chosenFileFor, useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import { getDraftConfig, setDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { abandonCreateForLocal, createForLocal } from '../../runtime/new-thread-coordinator';
import { isDraftDiscarded } from '../../new-thread/discarded-drafts';
import { resetNewThreadDraft } from '../../new-thread/reset-new-thread-draft';
import { useDraftReturnTarget } from '../../new-thread/use-draft-return-target';
import { archiveChat, discardChat } from '../../../../lib/api/chats';
import { applySetupConfig } from '../../../../lib/daemon/acp-session-config';
import { createAcpSession } from '../../../../lib/daemon/acp-sessions';
import { useDraftRow } from '../use-draft-row';

const DRAFT = '__LOCALID_draft';
const NEXT = '__LOCALID_next';
const CREATED = { id: 'chat-created' } as Chat;

const aui = vi.hoisted(() => ({
  state: { mainThreadId: '', newThreadId: '' },
  client: {
    threads: { switchToThread: vi.fn(), getState: () => ({ threadItems: [{ id: 'chat-before', status: 'regular' }] }) },
  },
}));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => aui.client,
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: aui.state }),
}));
vi.mock('../../../../lib/daemon/acp-sessions', () => ({ createAcpSession: vi.fn() }));
vi.mock('../../../../lib/daemon/acp-session-config', () => ({
  applySetupConfig: vi.fn(),
}));
vi.mock('../../../../lib/api/chats', () => ({
  archiveChat: vi.fn().mockResolvedValue(undefined),
  discardChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../new-thread/reset-new-thread-draft', async (original) => {
  const actual = await original<typeof import('../../new-thread/reset-new-thread-draft')>();
  return { resetNewThreadDraft: vi.fn(actual.resetNewThreadDraft) };
});

function configure(id: string, temporary = false) {
  setDraftConfig(id, {
    projectId: 'project',
    adapterId: 'claude',
    model: 'default',
    permissionMode: 'default',
    planMode: false,
    effort: null,
    fast: false,
    ultracode: false,
    adaptiveThinking: false,
    temporary,
  });
}

/** Holds the first `stage` request of the send back until `settle`. */
function hold(stage: 'create' | 'tuning') {
  let settle!: { resolve: (chat: Chat) => void; reject: (error: Error) => void };
  const response = new Promise<Chat>((resolve, reject) => (settle = { resolve, reject }));
  if (stage === 'create') vi.mocked(createAcpSession).mockReturnValueOnce(response);
  else vi.mocked(applySetupConfig).mockReturnValueOnce(response.then(() => undefined));
  return settle;
}
async function send() {
  let sent!: Promise<unknown>;
  await act(async () => {
    sent = createForLocal(DRAFT, 31415).catch((error: Error) => error.message);
  });
  return { sent };
}
function mount() {
  const { rerender, result } = renderHook(() => useDraftRow([]));
  return {
    row: result,
    select: (mainThreadId: string, newThreadId = aui.state.newThreadId) => {
      aui.state = { mainThreadId, newThreadId };
      rerender();
    },
  };
}
const resets = () => vi.mocked(resetNewThreadDraft).mock.calls.map(([id]) => id);
const cleanups = () => ({
  archived: vi.mocked(archiveChat).mock.calls.length,
  discarded: vi.mocked(discardChat).mock.calls.length,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createAcpSession).mockResolvedValue(CREATED);
  vi.mocked(applySetupConfig).mockResolvedValue(undefined);
  aui.state = { mainThreadId: DRAFT, newThreadId: DRAFT };
  configure(DRAFT);
  useDraftReturnTarget.getState().setReturnTarget('chat-before');
});
afterEach(() => {
  cleanup();
  abandonCreateForLocal(DRAFT);
  useDraftConfigStore.setState({ drafts: new Map() });
});

it.each([
  ['nothing', '', DRAFT],
  ['another chat', 'chat-before', NEXT],
])('discards an unsent draft when it is left, not while its New still shows %s', (_what, before, slotAfter) => {
  useDraftConfigStore.setState({ drafts: new Map() });
  aui.state.mainThreadId = before;
  const { select } = mount();
  act(() => configure(DRAFT));
  select(DRAFT);
  act(() => configure(NEXT));
  expect(resets()).toEqual([]);
  expect(getDraftConfig(DRAFT)).toBeDefined();

  select('chat-other', slotAfter);
  expect(resets()).toEqual([DRAFT]);
  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(getDraftConfig(NEXT)).toBeDefined();
  expect(useDraftReturnTarget.getState().returnThreadId).toBeNull();
});

it.each([
  ['create', 'pending', DRAFT],
  ['tuning', 'pending', DRAFT],
  ['create', 'pending', NEXT],
  ['create', 'done', DRAFT],
] as const)('keeps a sent draft whose %s is %s when its chat is selected, next slot %s', async (stage, state, slot) => {
  configure(NEXT);
  const { select } = mount();
  const { resolve } = hold(stage);
  const { sent } = await send();
  const settle = () =>
    act(async () => {
      resolve(CREATED);
      await sent;
    });
  if (state === 'done') await settle();
  select('chat-created', slot);
  await settle();
  await expect(sent).resolves.toEqual({ remoteId: 'chat-created' });
  expect(resets()).toEqual([]);
  expect(cleanups()).toEqual({ archived: 0, discarded: 0 });
  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(getDraftConfig(NEXT)).toBeDefined();
  expect(useDraftReturnTarget.getState().returnThreadId).toBeNull();
});

it.each([
  ['create', false, { archived: 0, discarded: 0 }],
  ['tuning', false, { archived: 1, discarded: 0 }],
  ['tuning', true, { archived: 0, discarded: 1 }],
] as const)(
  'cleans up once when the %s of a draft left behind fails, temporary=%s',
  async (stage, temporary, calls) => {
    configure(DRAFT, temporary);
    const { select } = mount();
    const { reject } = hold(stage);
    const { sent } = await send();
    select('chat-other');
    expect(resets()).toEqual([]);
    expect(getDraftConfig(DRAFT)).toBeDefined();

    await act(async () => {
      reject(new Error('failed'));
      await sent;
    });
    expect(getDraftConfig(DRAFT)).toBeUndefined();
    expect(resets()).toEqual([DRAFT]);
    expect(cleanups()).toEqual(calls);
  },
);

it('keeps an open draft whose send failed, and retries it on the same chat', async () => {
  vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('tuning failed'));
  mount();
  await expect((await send()).sent).resolves.toBe('tuning failed');
  expect(getDraftConfig(DRAFT)).toBeDefined();
  await expect((await send()).sent).resolves.toEqual({ remoteId: 'chat-created' });
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(resets()).toEqual([]);
});

it.each([
  [false, { archived: 1, discarded: 0 }],
  [true, { archived: 0, discarded: 1 }],
])('closes a draft while its chat is being created, temporary=%s', async (temporary, calls) => {
  configure(DRAFT, temporary);
  const { row } = mount();
  const { resolve } = hold('create');
  const { sent } = await send();
  const reference = { name: 'brief.md', text: 'the brief' };
  useFileReferences.getState().choose(DRAFT, { reference, workerId: 'studio' });
  act(() => row.current.onDiscard());
  expect(chosenFileFor(DRAFT)).toBeUndefined();
  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(isDraftDiscarded(DRAFT)).toBe(true);
  expect(aui.client.threads.switchToThread).toHaveBeenCalledExactlyOnceWith('chat-before');

  await act(async () => {
    resolve(CREATED);
    await sent;
  });
  expect(cleanups()).toEqual(calls);
});

it('keeps a new draft in a recycled slot when its reset and the switch land in one batch', () => {
  const { select } = mount();
  act(() => {
    resetNewThreadDraft(DRAFT);
    configure(DRAFT);
    aui.state = { ...aui.state, mainThreadId: 'chat-before' };
  });
  vi.mocked(resetNewThreadDraft).mockClear();
  select('chat-before');
  expect(getDraftConfig(DRAFT)).toBeDefined();
  expect(resets()).toEqual([]);
});

it('leaves a draft alone that another effect commits in the render that leaves it', () => {
  const { rerender } = renderHook(() => {
    const { mainThreadId } = aui.state;
    useEffect(() => {
      if (mainThreadId === 'chat-created') useDraftConfigStore.getState().clearDraft(DRAFT);
    }, [mainThreadId]);
    return useDraftRow([]);
  });
  aui.state = { ...aui.state, mainThreadId: 'chat-created' };
  rerender();
  expect(resets()).toEqual([]);
});
