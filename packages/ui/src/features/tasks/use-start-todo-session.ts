import { watchOwner } from '../chat/outbox/scope';
import { useTaskStart } from './use-task-start';
import { getAttachment, listAttachments, startTodoSession } from '@/lib/api/todos';
import { mfToast } from '@/lib/toast';

async function loadImages(port: number, todoId: string): Promise<File[]> {
  try {
    const current = watchOwner();
    const metas = await listAttachments(port, todoId);
    if (!current()) return [];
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
  return (todoId: string, projectId: string) =>
    start(`todo:${todoId}`, async (requestId) => {
      const [session, images] = await Promise.all([
        startTodoSession(port, todoId, projectId, requestId),
        loadImages(port, todoId),
      ]);
      return { ...session, images };
    });
}
