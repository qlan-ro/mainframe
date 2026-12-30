import { ChecklistIcon } from '@/components/ui/glyphs';
import { taskId } from '@/features/chat/composer/draft-content/compose-message';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { IconLead, RemoveTileButton } from '@/features/chat/composer/draft-content/DraftTile';
import { NoteCard, type NoteOpen } from '@/features/chat/composer/draft-content/NoteCard';
import { useNoteOn } from '@/features/chat/composer/draft-content/use-note-on';
import { patchDraftConfig, type DraftCfg } from '../runtime/draft-config';

type Task = NonNullable<DraftCfg['task']>;

export function DraftTask({ threadId, task, ...open }: { threadId: string; task: Task } & NoteOpen) {
  const id = taskId(task);
  const note = useNoteOn(threadId, { on: 'task', id, name: task.title });
  return (
    <NoteCard
      testId="composer-task-tile"
      lead={
        <IconLead>
          <ChecklistIcon />
        </IconLead>
      }
      title={task.title}
      where={[task.title, task.detail].filter(Boolean).join(' · ')}
      remark={task.issue ? task.detail : undefined}
      preview={
        <div className="px-1 text-body wrap-anywhere">
          {task.title}
          <p className="text-meta text-muted-foreground">{task.detail ?? 'Task'}</p>
        </div>
      }
      remove={
        <RemoveTileButton
          data-testid="composer-task-remove"
          label="Remove task"
          onClick={() => {
            patchDraftConfig(threadId, { task: undefined, taskKey: undefined });
            useDraftContent.getState().remove(threadId, id);
          }}
        />
      }
      {...note}
      {...open}
    />
  );
}
