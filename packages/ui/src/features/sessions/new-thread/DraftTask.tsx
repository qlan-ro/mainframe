import { X, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { patchDraftConfig, useDraftConfig } from '../runtime/draft-config';

export function DraftTask({ threadId }: { threadId: string }) {
  const task = useDraftConfig(threadId)?.task;
  if (!task) return null;
  return (
    <div className="mb-2 flex min-w-0 items-center gap-2 rounded-md border px-2 py-1 text-body">
      <ListChecks aria-hidden className="size-4 shrink-0" />
      <FadeLabel className="flex-1">{task.title}</FadeLabel>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Remove task"
        onClick={() => patchDraftConfig(threadId, { task: undefined, taskKey: undefined })}
      >
        <X />
      </Button>
    </div>
  );
}
