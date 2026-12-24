// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { LineCommentInput } from '@/lib/editor/format-line-comment';

const PORT = 31415;
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => PORT }));
const identity = { chatId: undefined as string | undefined, projectId: 'proj-1' };
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity }));
const draft = { current: undefined as unknown };
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => draft.current }));
const mockInitialize = vi.fn();
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threadListItem: () => ({ initialize: mockInitialize }) }),
}));
const mockSendMessage = vi.fn();
const chatConfig = { directoryMissing: false, delegation: undefined as unknown };
const mockGetOrCreate = vi.fn();
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: (...args: unknown[]) => mockGetOrCreate(...args) },
}));
vi.mock('@/lib/editor/format-line-comment', () => ({ formatReviews: () => 'formatted review text' }));

import { useSendReview } from '../use-send-review';

const ITEMS: LineCommentInput[] = [{ startLine: 1, endLine: 1, lineContent: 'const x = 1;', comment: 'Use let here' }];
const send = (items = ITEMS) => renderHook(() => useSendReview()).result.current([{ filePath: 'src/foo.ts', items }]);

beforeEach(() => {
  vi.clearAllMocks();
  identity.chatId = undefined;
  draft.current = { projectId: 'proj-1' };
  mockInitialize.mockResolvedValue({ remoteId: 'chat-new', externalId: undefined });
  mockSendMessage.mockResolvedValue(undefined);
  chatConfig.directoryMissing = false;
  chatConfig.delegation = undefined;
  mockGetOrCreate.mockReturnValue({ sendMessage: mockSendMessage, getState: () => ({ chatConfig }) });
});

describe('useSendReview', () => {
  it('sends to the active chat without initializing a draft', async () => {
    identity.chatId = 'chat-abc';
    await expect(send()).resolves.toBe('sent');
    expect(mockInitialize).not.toHaveBeenCalled();
    expect(mockGetOrCreate).toHaveBeenCalledWith('chat-abc', PORT);
    expect(mockSendMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        role: 'user',
        content: [expect.objectContaining({ type: 'text', text: 'formatted review text' })],
      }),
    );
  });

  it('initializes the draft, then sends to the adopted remote id', async () => {
    await expect(send()).resolves.toBe('sent');
    expect(mockInitialize).toHaveBeenCalledTimes(1);
    expect(mockGetOrCreate).toHaveBeenCalledWith('chat-new', PORT);
    expect(mockSendMessage).toHaveBeenCalledTimes(1);
  });

  it('does not claim a send the chat refuses because its directory is missing', async () => {
    identity.chatId = 'chat-abc';
    chatConfig.directoryMissing = true;
    await expect(send()).resolves.toBe('refused');
  });

  it('sends nothing into the read-only chat of a delegated task', async () => {
    identity.chatId = 'chat-abc';
    chatConfig.delegation = { taskId: 't', status: 'completed' };
    await expect(send()).resolves.toBe('read-only');
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'there is no session or draft', setup: () => (draft.current = undefined), items: ITEMS },
    { name: 'the review is empty', setup: () => undefined, items: [] },
  ])('initializes and sends nothing when $name', async ({ setup, items }) => {
    setup();
    await send(items);
    expect(mockInitialize).not.toHaveBeenCalled();
    expect(mockGetOrCreate).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'initialize', setup: () => mockInitialize.mockRejectedValue(new Error('boom')), sent: 0 },
    { name: 'sendMessage', setup: () => mockSendMessage.mockRejectedValue(new Error('boom')), sent: 1 },
  ])('rejects when $name fails so the notes are kept', async ({ setup, sent }) => {
    setup();
    await expect(send()).rejects.toThrow('boom');
    expect(mockSendMessage).toHaveBeenCalledTimes(sent);
  });
});
