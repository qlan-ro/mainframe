/**
 * Behavior test: a failed send puts the message's attachments back into the
 * composer (task 5, todo #219).
 *
 * Mirrors the mock harness of use-chat-thread-runtime-active.test.tsx (same
 * `createForLocal`/`attachment-adapter`/`project-messages`/`select-front`
 * mocks); the `useExternalStoreRuntime` mock is extended to return a fake
 * runtime object exposing `thread.composer.addAttachment`, since the restore
 * path calls it on the runtime the hook itself produced.
 */
import { renderHook, act } from '@testing-library/react';
import { StrictMode, useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AcpChatController } from '../../controller/acp-chat-controller';
import type { AppendMessage } from '@assistant-ui/react';

vi.mock('../../../sessions/runtime/new-thread-coordinator', () => ({
  createForLocal: vi.fn().mockResolvedValue({ remoteId: 'chat-77' }),
}));

vi.mock('../../../sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { adopt: vi.fn() },
}));

const addAttachmentSpy = vi.fn().mockResolvedValue(undefined);
// Draft-stash unmount capture (#178) reads composer.getState() unconditionally —
// stub it alongside addAttachment so unmount() doesn't throw in these tests.
const composerGetStateSpy = vi.fn(() => ({ text: '', attachments: [] }));

type ExternalStoreOpts = {
  onNew?: (msg: AppendMessage) => Promise<void>;
  [key: string]: unknown;
};

const capturedOnNew: { current: ((msg: AppendMessage) => Promise<void>) | undefined } = { current: undefined };

vi.mock('@assistant-ui/react', () => ({
  useExternalStoreRuntime: (opts: ExternalStoreOpts) => {
    capturedOnNew.current = opts.onNew;
    return { thread: { composer: { addAttachment: addAttachmentSpy, getState: composerGetStateSpy } } };
  },
  useAuiState: vi.fn(() => undefined),
}));

vi.mock('../../composer/attachment-adapter', () => ({
  createAttachmentAdapter: () => ({}),
}));

vi.mock('../../controller/transcript-projector', () => ({
  TranscriptProjector: class {
    projectRepository() {
      return { messages: [] };
    }
    projectMessages() {
      return [];
    }
  },
}));

import {
  draftItemsOf,
  holdSentCaptures,
  restoreSentCapture,
  type DraftCapture,
} from '../../composer/draft-content/draft-content-store';
import { useChatThreadRuntime as _useChatThreadRuntime } from '../use-chat-thread-runtime';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AssistantRuntime } from '@assistant-ui/react';

const useChatThreadRuntime = _useChatThreadRuntime as (
  controller: AcpChatController,
  port: number,
  opts?: { active?: boolean },
) => AssistantRuntime;

const PORT = 9999;

it('activates before paint and balances StrictMode subscriptions across a controller switch', () => {
  const order: string[] = [];
  const makeTracked = (id: string) => {
    const controller = makeController(async () => {});
    vi.spyOn(controller, 'subscribeLive').mockImplementation(() => {
      order.push(`${id}:subscribe`);
      return () => order.push(`${id}:unsubscribe`);
    });
    vi.spyOn(controller, 'setActive').mockImplementation((active) => {
      order.push(`${id}:${active ? 'activate' : 'deactivate'}`);
    });
    return controller;
  };
  const first = makeTracked('first');
  const second = makeTracked('second');
  const { rerender, unmount } = renderHook(
    ({ controller, id }) => {
      useChatThreadRuntime(controller, PORT, { active: true });
      useLayoutEffect(() => {
        expect(order[order.length - 1]).toBe(`${id}:activate`);
      }, [controller, id]);
    },
    { initialProps: { controller: first, id: 'first' }, wrapper: StrictMode },
  );
  expect(order).toEqual([
    'first:subscribe',
    'first:activate',
    'first:unsubscribe',
    'first:deactivate',
    'first:subscribe',
    'first:activate',
  ]);
  rerender({ controller: second, id: 'second' });
  unmount();
  expect(order.slice(6)).toEqual([
    'first:unsubscribe',
    'first:deactivate',
    'second:subscribe',
    'second:activate',
    'second:unsubscribe',
    'second:deactivate',
  ]);
});

function makeController(
  sendMessage: (msg: AppendMessage) => Promise<void>,
  opts: { hasRemoteId?: boolean } = {},
): AcpChatController {
  const stableState: ChatThreadState = createChatThreadState('chat-existing');
  return {
    subscribeState: (_l: () => void) => () => {},
    subscribeLive: () => () => {},
    setActive: (_active: boolean) => {},
    getState: () => stableState,
    getThreadId: () => 'chat-existing',
    hasRemoteId: () => opts.hasRemoteId ?? true,
    load: vi.fn().mockResolvedValue(undefined),
    setRemoteId: vi.fn(),
    sendMessage: vi.fn(sendMessage),
    markAttachmentsRestoredForFailure: vi.fn(),
    cancel: vi.fn().mockResolvedValue(undefined),
    replyToPermission: vi.fn().mockResolvedValue(undefined),
    cancelQueued: vi.fn().mockResolvedValue(undefined),
    editQueued: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(undefined),
  } as unknown as AcpChatController;
}

function makeFile(name: string): File {
  return new File(['x'], name, { type: 'image/png' });
}

function messageWithAttachments(files: File[]): AppendMessage {
  return {
    role: 'user',
    content: [{ type: 'text', text: 'hi' }],
    attachments: files.map((file, i) => ({
      id: `att-${i}`,
      type: 'image',
      name: file.name,
      contentType: file.type,
      status: { type: 'complete' },
      content: [],
      file,
    })),
    parentId: null,
  } as unknown as AppendMessage;
}

beforeEach(() => {
  vi.clearAllMocks();
  capturedOnNew.current = undefined;
});

describe('useChatThreadRuntime — attachments return to the composer on a failed send', () => {
  it('calls addAttachment once per file, in order, when sendMessage rejects with a 401', async () => {
    const authError = Object.assign(new Error('Unauthorized'), { status: 401 });
    const controller = makeController(() => Promise.reject(authError));
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const fileA = makeFile('a.png');
    const fileB = makeFile('b.png');
    const msg = messageWithAttachments([fileA, fileB]);

    await act(async () => {
      await expect(capturedOnNew.current?.(msg)).rejects.toBe(authError);
    });

    expect(addAttachmentSpy).toHaveBeenCalledTimes(2);
    expect(addAttachmentSpy.mock.calls[0]![0]).toBe(fileA);
    expect(addAttachmentSpy.mock.calls[1]![0]).toBe(fileB);
    unmount();
  });

  it('still rejects onNew with the original error (the caller must see the failure)', async () => {
    const authError = Object.assign(new Error('Unauthorized'), { status: 401 });
    const controller = makeController(() => Promise.reject(authError));
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const msg = messageWithAttachments([makeFile('a.png')]);

    await expect(capturedOnNew.current?.(msg)).rejects.toBe(authError);
    unmount();
  });

  it('never calls addAttachment when sendMessage resolves', async () => {
    const controller = makeController(() => Promise.resolve());
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const msg = messageWithAttachments([makeFile('a.png')]);

    await act(async () => {
      await capturedOnNew.current?.(msg);
    });

    expect(addAttachmentSpy).not.toHaveBeenCalled();
    unmount();
  });

  it('never calls addAttachment for a rejecting send with no attachments, and still rejects', async () => {
    const boom = new Error('boom');
    const controller = makeController(() => Promise.reject(boom));
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const msg = messageWithAttachments([]);

    await expect(capturedOnNew.current?.(msg)).rejects.toBe(boom);
    expect(addAttachmentSpy).not.toHaveBeenCalled();
    unmount();
  });

  it('restores attachments when createForLocal rejects (no remoteId yet, e.g. a stale token 401ing createChat)', async () => {
    const { createForLocal } = await import('../../../sessions/runtime/new-thread-coordinator');
    const authError = Object.assign(new Error('Unauthorized'), { status: 401 });
    vi.mocked(createForLocal).mockRejectedValueOnce(authError);

    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const controller = makeController(sendMessage, { hasRemoteId: false });
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const fileA = makeFile('a.png');
    const msg = messageWithAttachments([fileA]);

    await expect(capturedOnNew.current?.(msg)).rejects.toBe(authError);

    expect(sendMessage).not.toHaveBeenCalled();
    expect(addAttachmentSpy).toHaveBeenCalledTimes(1);
    expect(addAttachmentSpy.mock.calls[0]![0]).toBe(fileA);
    unmount();
  });

  it('gives a capture back as its tile, not as a file, when the chat could not be created', async () => {
    const { createForLocal } = await import('../../../sessions/runtime/new-thread-coordinator');
    vi.mocked(createForLocal).mockRejectedValueOnce(new Error('401'));
    const capture: DraftCapture = {
      id: 'att-0',
      kind: 'capture',
      type: 'screenshot',
      imageDataUrl: 'data:image/png;base64,AA',
      note: 'wide',
    };
    holdSentCaptures('t1', [capture]);
    const controller = makeController(() => Promise.resolve(), { hasRemoteId: false });
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    await expect(capturedOnNew.current?.(messageWithAttachments([makeFile('element1.png')]))).rejects.toThrow('401');

    expect(draftItemsOf('t1')).toEqual([capture]);
    expect(addAttachmentSpy).not.toHaveBeenCalled();
    expect(controller.markAttachmentsRestoredForFailure).toHaveBeenCalled();
    // Settled: a later failure of something else does not bring it back again.
    expect(restoreSentCapture('att-0')).toBe(false);
    unmount();
  });

  it('marks the pending failure only after every attachment was restored', async () => {
    const authError = Object.assign(new Error('Unauthorized'), { status: 401 });
    const controller = makeController(() => Promise.reject(authError));
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const msg = messageWithAttachments([makeFile('a.png'), makeFile('b.png')]);

    await expect(capturedOnNew.current?.(msg)).rejects.toBe(authError);

    expect(controller.markAttachmentsRestoredForFailure).toHaveBeenCalledWith(authError);
    unmount();
  });

  it('does not mark attachments restored when a re-add fails', async () => {
    addAttachmentSpy.mockRejectedValueOnce(new Error('add failed'));
    const authError = Object.assign(new Error('Unauthorized'), { status: 401 });
    const controller = makeController(() => Promise.reject(authError));
    const { unmount } = renderHook(() => useChatThreadRuntime(controller, PORT, { active: false }));

    const msg = messageWithAttachments([makeFile('a.png'), makeFile('b.png')]);

    await expect(capturedOnNew.current?.(msg)).rejects.toBe(authError);

    expect(controller.markAttachmentsRestoredForFailure).not.toHaveBeenCalled();
    unmount();
  });
});
