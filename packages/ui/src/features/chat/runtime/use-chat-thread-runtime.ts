'use client';

/**
 * Per-chat runtime hook — mirrors react-opencode's `useOpenCodeThreadRuntime`.
 *
 * Wires an AcpChatController to assistant-ui's `useExternalStoreRuntime`.
 * The controller is created once per thread id (global registry) and kept warm
 * across switches via `subscribeState`; `opts.active` gates `subscribeLive` (the
 * live WS sub). `onNew` creates the daemon chat for a `__LOCALID_*` thread
 * (createForLocal → setRemoteId) before the first send.
 *
 * The `extras` contract and its consumer hooks (`useChatExtras`,
 * `useWorktreeOffer`, …) live in `chat-extras.ts`.
 */
import { useExternalStoreRuntime } from '@assistant-ui/react';
import { createAttachmentAdapter } from '../composer/attachment-adapter';

/** Stateless — the per-chat daemon upload happens in the controller on send.
 *  Exported for the workspace tabs (`use-conversation-thread`), which build an
 *  ExternalThread client with the same adapter. */
export const CHAT_ATTACHMENT_ADAPTER = createAttachmentAdapter();
const ATTACHMENT_ADAPTER = CHAT_ATTACHMENT_ADAPTER;
import type { AppendMessage, AssistantRuntime } from '@assistant-ui/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import type { AcpChatController } from '../controller/acp-chat-controller';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TranscriptProjector } from '../controller/transcript-projector';
import type { StoreMessage } from '../view-model/aui-bridge';
import { buildChatExtras, isRunningFromState, useChatExtrasState } from './chat-extras';
import { createForLocal } from '../../sessions/runtime/new-thread-coordinator';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { change, getRecord, outboxIdOf, useOutbox } from '../outbox/outbox';
import { reportUnsent } from '../outbox/report-unsent';
import { sendFailureReason } from '../controller/describe-send-error';
import { useComposerDraft } from './use-composer-draft';

// ---------------------------------------------------------------------------
// Controller state → useSyncExternalStore
// ---------------------------------------------------------------------------

export function useControllerState(controller: AcpChatController): ChatThreadState {
  // The subscribe/getSnapshot callbacks MUST be stable. An inline arrow gets a
  // fresh identity every render, which makes useSyncExternalStore re-subscribe
  // on every render. `subscribeState` only registers a state-change listener
  // (it never opens a WS sub), so this stays cheap; the live WS sub is gated
  // separately via `subscribeLive` in the active effect. Keep them stable.
  const subscribe = useCallback((listener: () => void) => controller.subscribeState(listener), [controller]);
  const getSnapshot = useCallback(() => controller.getState(), [controller]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// ---------------------------------------------------------------------------
// Main hook
// ---------------------------------------------------------------------------

export function useChatThreadRuntime(
  controller: AcpChatController,
  port: number,
  opts?: { active?: boolean; chatId?: string; ownsComposer?: boolean; shownInTab?: boolean; archived?: boolean },
): AssistantRuntime {
  const state = useControllerState(controller); // uses controller.subscribeState (always)

  // Seed from REST once on mount (deduped by loadPromise inside controller).
  // A __LOCALID_* thread is a no-op here — controller.load() early-returns until
  // setRemoteId adopts a real daemon id (which re-fires the load itself).
  useEffect(() => {
    void controller.load();
  }, [controller]);

  // Dormancy (D2/D4, todo #350 T33): the side-band WS sub AND the facade
  // plane's subscription both gate on the same active boolean, in the same
  // effect. setActive is called unconditionally so a flip to inactive
  // detaches even without a cleanup running (StrictMode double-invoke
  // safety net); the cleanup path (deactivation, or unmount) is what
  // actually detaches in the common case.
  const active = opts?.active ?? false;
  useLayoutEffect(() => {
    const stopLive = active ? controller.subscribeLive() : undefined;
    controller.setActive(active);
    if (!active) return;
    return () => {
      stopLive?.();
      controller.setActive(false);
    };
  }, [controller, active]);

  const isRunning = isRunningFromState(state);

  // One projector per mounted thread: it keeps every unchanged message (and
  // every unchanged tool-call part) referentially stable across frames, which
  // is what lets assistant-ui skip the rest of the transcript on a chunk.
  const projector = useMemo(() => new TranscriptProjector(), []);
  const unsent = useOutbox((s) => s.records);
  const messageRepository = useMemo(() => projector.projectRepository(state, unsent), [projector, state, unsent]);

  const extrasState = useChatExtrasState(state);
  const extras = useMemo(() => buildChatExtras(controller, port, extrasState), [controller, port, extrasState]);

  // onNew: a new (__LOCALID_*) thread has no daemon chat yet — create it, adopt
  // its id (setRemoteId), then send. A thread that already has a remoteId
  // (pre-existing chat, or one created earlier this session) just sends.
  const onNew = useCallback(
    async (message: AppendMessage): Promise<void> => {
      const id = outboxIdOf(message);
      // Creating the chat can fail before a pending bubble exists, after the composer reset.
      try {
        if (!controller.hasRemoteId()) {
          const { remoteId } = await createForLocal(controller.getThreadId(), port, getRecord(id)?.setup?.taskKey);
          chatControllerRegistry.adopt(controller, remoteId);
        }
        await controller.sendMessage(message);
      } catch (error) {
        // A send that got as far as the controller has said so there.
        const failed = change(id, ['sending'], () => ({ state: 'failed', reason: sendFailureReason(error) }));
        if (failed) reportUnsent(failed);
        console.warn('[chat] send failed', error);
      }
    },
    [controller, port],
  );

  const runtime = useExternalStoreRuntime<StoreMessage>({
    isDisabled: opts?.archived,
    isLoading: state.loadState.type === 'loading',
    isRunning,
    messageRepository,
    extras,
    adapters: { attachments: ATTACHMENT_ADAPTER },
    onNew,
    onCancel: async () => {
      await controller.cancel();
    },
  });

  useComposerDraft(runtime, {
    threadId: opts?.chatId ?? controller.getThreadId(),
    ownsComposer: opts?.ownsComposer ?? true,
    shownInTab: opts?.shownInTab ?? false,
  });

  return runtime;
}
