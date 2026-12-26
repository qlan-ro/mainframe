/**
 * useStartTodoSession — navigates to a new session prefilled with the todo's
 * agent-first message, matching desktop ComposerCard.tsx:217 behavior.
 *
 * Daemon contract: `start-session` creates an EMPTY chat and returns `chatId`
 * + `initialMessage` separately. The daemon does NOT seed the message. The
 * client prefills the composer with it and the task's images (not auto-sent).
 *
 * Thread-id resolution: the daemon's `chatId` IS the `remoteId` in the thread
 * list (chatToThreadCustom sets `remoteId = chat.id`). After `reload()`, the
 * new thread item appears in the list keyed by its `remoteId`. switchToThread
 * accepts a `remoteId` directly (RemoteThreadListThreadListRuntimeCore
 * lookups via threadIdMap[remoteId] → mappingId), so we pass `chatId`
 * directly — no manual resolution of item.id needed.
 *
 * Confirmed in: SearchPalette.tsx:51 (calls switchToThread with remoteId).
 *
 * Status transition: if the todo is `open`, it is moved to `in_progress`
 * before the session starts (mirrors desktop behavior).
 *
 * `projectId` is a per-call argument, not a hook-level one: Tasks shows
 * several projects at once now (multi-project), so each todo carries its
 * OWN project — there is no single "the" project to bind the hook to.
 */
import { rememberSession, taskKey } from './task-sessions';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { getAttachment, listAttachments, moveTodo, startTodoSession, type TodoStatus } from '@/lib/api/todos';
import { mfToast } from '@/lib/toast';
import { useTodosStore } from './use-todos-store';

async function loadImages(port: number, todoId: string): Promise<File[]> {
  try {
    const metas = await listAttachments(port, todoId);
    return await Promise.all(
      metas.map(async ({ id, filename, mimeType }) => {
        const { data } = await getAttachment(port, todoId, id);
        const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
        return new File([bytes], filename, { type: mimeType });
      }),
    );
  } catch (err) {
    console.warn('[tasks] load images for a session failed', err);
    mfToast.error('Could not attach the images of this task');
    return [];
  }
}

export function useStartTodoSession(
  port: number,
): (todoId: string, projectId: string, currentStatus?: TodoStatus) => Promise<void> {
  const aui = useAui();

  return useCallback(
    async (todoId: string, projectId: string, currentStatus?: TodoStatus): Promise<void> => {
      const key = taskKey(todoId);
      if (currentStatus === 'open') {
        await moveTodo(port, todoId, 'in_progress');
        await useTodosStore.getState().load(port, projectId);
      }
      const [{ chatId, initialMessage }, images] = await Promise.all([
        startTodoSession(port, todoId, projectId),
        loadImages(port, todoId),
      ]);
      rememberSession(key, chatId);
      // Reload the thread list so the new remote chat appears before switching.
      await aui.threads.reload();
      // chatId IS the remoteId; switchToThread resolves it via threadIdMap.
      // Await it: the switch is async (mainThreadId only catches up when it
      // resolves), so prefilling before it lands would setText on the previously
      // active thread's composer and open the new chat blank (#212). The scope
      // declares `void` but returns the runtime's promise, so the await holds.
      await aui.threads.switchToThread(chatId);
      // Prefill the new chat's composer — NOT auto-sent (parity with desktop).
      aui.composer.setText(initialMessage);
      for (const image of images) {
        // The adapter toasts the one it refuses.
        aui.composer.addAttachment(image).catch((err: unknown) => console.warn('[tasks] attach image failed', err));
      }
    },
    [port, aui],
  );
}
