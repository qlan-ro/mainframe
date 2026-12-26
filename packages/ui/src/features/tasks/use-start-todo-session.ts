import { useTaskStart } from './use-task-start';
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

export function useStartTodoSession(port: number) {
  const start = useTaskStart(port);
  return (todoId: string, projectId: string, currentStatus?: TodoStatus) =>
    start(
      `todo:${todoId}`,
      async (requestId) => {
        const [session, images] = await Promise.all([
          startTodoSession(port, todoId, projectId, requestId),
          loadImages(port, todoId),
        ]);
        return { ...session, images };
      },
      async () => {
        if (currentStatus !== 'open') return;
        await moveTodo(port, todoId, 'in_progress');
        await useTodosStore.getState().load(port, projectId);
      },
    );
}
