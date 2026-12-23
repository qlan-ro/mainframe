import { useState } from 'react';
import { router } from 'expo-router';
import { Sheet, SheetTitle } from '../ui/sheet';
import { SheetRow } from '../ui/sheet-row';
import { Btn } from '../ui/btn';
import { ApiRequestError, cancelDelegatedTask } from '../../lib/api';
import { showToast } from '../../store/toast';
import {
  taskStatusLabel,
  type DelegatedTaskRow,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { isTerminalTaskStatus } from '@qlan-ro/mainframe-types';

interface DelegatedTasksSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The parent chat that delegated the tasks (the cancel route is scoped to it). */
  chatId: string;
  rows: DelegatedTaskRow[];
}

/** The tasks a chat delegated: tap one to open its chat, or cancel it while unfinished. */
export function DelegatedTasksSheet({ visible, onClose, chatId, rows }: DelegatedTasksSheetProps) {
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const cancel = async (taskId: string) => {
    setPending((prev) => new Set(prev).add(taskId));
    try {
      await cancelDelegatedTask(chatId, taskId);
    } catch (err) {
      // A 404: the task finished between the render and the tap. Anything else left it running.
      console.warn('[chat] cancelDelegatedTask failed', err);
      showToast(
        err instanceof ApiRequestError && err.status === 404
          ? 'That task already finished'
          : 'Could not cancel the task. Try again.',
      );
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      scroll
      testID="delegated-tasks-sheet"
      header={<SheetTitle title="Delegated tasks" onClose={onClose} testID="delegated-tasks-sheet-title" />}
    >
      {rows.map((row, i) => (
        <SheetRow
          key={row.taskId}
          first={i === 0}
          testID={`delegated-task-row-${row.taskId}`}
          title={row.title}
          note={
            row.resumedState === 'running' ? 'running' : row.waiting ? 'waiting for you' : taskStatusLabel(row.status)
          }
          onPress={() => {
            onClose();
            router.push(`/chat/${row.itemId}`);
          }}
          action={
            !isTerminalTaskStatus(row.status) ? (
              <Btn
                small
                kind="danger"
                accessibilityLabel={`Cancel ${row.title}`}
                testID={`delegated-task-cancel-${row.taskId}`}
                disabled={pending.has(row.taskId)}
                onPress={() => void cancel(row.taskId)}
              >
                Cancel
              </Btn>
            ) : undefined
          }
        />
      ))}
    </Sheet>
  );
}
