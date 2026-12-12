import { useState } from 'react';
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AcpChatController } from '../../../chat/controller/acp-chat-controller';
import { chatControllerRegistry as registry } from '../chat-controller-registry';
import { useChatController } from '../use-chat-controller';

// A plain `function`, not an arrow, so the registry can `new` it.
vi.mock('../../../chat/controller/acp-chat-controller', () => ({
  AcpChatController: vi.fn(function (chatId: string) {
    return { chatId, dispose: vi.fn(), setRemoteId: vi.fn() };
  }),
}));
const releaseTranscriptViewModels = vi.hoisted(() => vi.fn());
vi.mock('@/features/chat/messages/turn/use-transcript-turns', () => ({ releaseTranscriptViewModels }));

const PORT = 31415;
const get = (id: string) => registry.getOrCreate(id, PORT);
const disposals = (controller: AcpChatController) => vi.mocked(controller.dispose).mock.invocationCallOrder;

afterEach(() => {
  registry.disposeAll();
  vi.clearAllMocks();
});

it('hands out one controller per id until it is disposed', () => {
  const chat = get('chat-1');
  const draft = get('__LOCALID_a');
  expect([chat, draft]).toMatchObject([{ chatId: 'chat-1' }, { chatId: '__LOCALID_a' }]);
  expect(get('chat-1')).toBe(chat);

  registry.dispose('never-registered');
  registry.dispose('chat-1');
  expect(disposals(chat)).toHaveLength(1);
  const fresh = get('chat-1');
  expect(fresh).not.toBe(chat);

  registry.disposeAll();
  expect([chat, draft, fresh].map((controller) => disposals(controller).length)).toEqual([1, 1, 1]);
  expect(get('__LOCALID_a')).not.toBe(draft);
});

// #275: the router switches onto the daemon id after the first send; a blank controller there loses the message.
it('an adopted draft controller answers to both ids, and disposing either drops both', () => {
  const draft = get('__LOCALID_a');
  registry.adopt(draft, 'chat-9');
  registry.adopt(draft, 'chat-9');
  expect([get('chat-9'), get('__LOCALID_a')]).toEqual([draft, draft]);
  expect(get('chat-9')).toBe(draft);
  expect(disposals(draft)).toEqual([]);

  registry.dispose('chat-9');
  expect(disposals(draft)).toHaveLength(1);
  expect(get('__LOCALID_a')).not.toBe(draft);
});

/** Shaped like the real callers, so the React Compiler would cache an inline lookup per (chatId, port). */
function useHolder(chatId: string): { controller: AcpChatController } {
  const [port] = useState(PORT);
  const controller = useChatController(chatId, port);
  return { controller };
}

it('a mounted holder follows the registry when its controller is replaced or disposed', () => {
  const { result, rerender } = renderHook(() => useHolder('chat-9'));
  const held = () => {
    rerender();
    return result.current.controller;
  };
  const stale = result.current.controller;
  expect(held()).toBe(stale);

  const draft = get('__LOCALID_a');
  registry.adopt(draft, 'chat-9');
  expect(held()).toBe(draft);
  expect(disposals(stale)).toHaveLength(1);
  expect(releaseTranscriptViewModels).toHaveBeenCalledExactlyOnceWith(stale);
  expect(releaseTranscriptViewModels.mock.invocationCallOrder[0]).toBeLessThan(disposals(stale)[0]!);

  registry.dispose('chat-9');
  expect(releaseTranscriptViewModels).toHaveBeenLastCalledWith(draft);
  expect(held()).not.toBe(draft);
  expect(held()).toBe(get('chat-9'));
});
