import { ChecklistIcon } from '@/components/ui/glyphs';
import { DraftTile, RemoveTileButton } from '@/features/chat/composer/draft-content/DraftTile';
import { patchDraftConfig, useDraftConfig } from '../runtime/draft-config';

export function DraftTask({ threadId }: { threadId: string }) {
  const task = useDraftConfig(threadId)?.task;
  if (!task) return null;
  return (
    <DraftTile
      testId="composer-task-tile"
      lead={
        <span aria-hidden className="grid size-7 shrink-0 place-items-center">
          <ChecklistIcon className="size-4 text-ink-secondary" />
        </span>
      }
      title={task.title}
      detail={task.detail ?? 'Task'}
      full={task.title}
      remove={
        <RemoveTileButton
          data-testid="composer-task-remove"
          label="Remove task"
          onClick={() => patchDraftConfig(threadId, { task: undefined, taskKey: undefined })}
        />
      }
    />
  );
}
