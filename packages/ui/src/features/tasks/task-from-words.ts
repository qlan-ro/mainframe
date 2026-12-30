/** Selected words that become a task at once, with Undo. */
import { fromSession, type SessionPlace } from '@qlan-ro/mainframe-client-core/api/session-link';
import { deleteTodo } from '@/lib/api/todos';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { useTodosStore } from './use-todos-store';

const TITLE_LENGTH = 120;
const UNDO_MS = 10_000;

export interface TaskWords {
  text: string;
  /** Where they were, for the link on the task. */
  from?: SessionPlace & { title?: string };
}

/** One line, cut between words. The whole text stays in the details when the title doesn't hold it. */
export function taskFields({ text, from }: TaskWords): { title: string; body: string } {
  const whole = text.trim();
  const line = whole.replace(/\s+/g, ' ');
  const cut = line.length > TITLE_LENGTH;
  const short = cut ? `${line.slice(0, TITLE_LENGTH).replace(/\s+\S*$/, '')}…` : line;
  const source = from && fromSession(from.title?.trim() || 'Untitled session', from);
  return {
    title: short.charAt(0).toUpperCase() + short.slice(1),
    body: [cut || whole.includes('\n') ? whole : '', source].filter(Boolean).join('\n\n'),
  };
}

let saving = false;

interface Target {
  port: number;
  projectId: string;
  /** Runs once the task is saved. Answers with what Undo does besides. */
  onSaved?: () => (() => void) | undefined;
}

export async function saveWordsAsTask(words: TaskWords, { port, projectId, onSaved }: Target): Promise<void> {
  if (saving || !words.text.trim()) return;
  saving = true;
  try {
    const { create, load } = useTodosStore.getState();
    const input = { requestId: crypto.randomUUID(), projectId, type: 'feature', priority: 'medium' } as const;
    const task = await create(port, { ...input, ...taskFields(words) }, projectId);
    const putBack = onSaved?.();
    const undo = async () => {
      try {
        await deleteTodo(port, task.id);
        putBack?.();
        void load(port, projectId);
      } catch (error) {
        mfToast.error('Couldn’t undo the task', { description: errorMessage(error) });
      }
    };
    mfToast.success(`Saved as task #${task.number}`, {
      duration: UNDO_MS,
      action: { label: 'Undo', onClick: () => void undo() },
    });
  } catch (error) {
    mfToast.error('Couldn’t save the task', { description: errorMessage(error) });
  } finally {
    saving = false;
  }
}
