import { FadeLabel } from '@/components/ui/fade-label';
import { useMemo, useState } from 'react';
import { Button, RowActions } from '@/components/ui/button';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import {
  useDraftContent,
  useDraftItems,
  type DraftCodeNote,
} from '@/features/chat/composer/draft-content/draft-content-store';
import { emitSurfaceIntent } from '@/store/surface-intents';

export function useMessageComments() {
  const thread = useActiveThreadId();
  const items = useDraftItems(thread);
  const comments = useMemo(
    () => items.filter((item): item is DraftCodeNote => item.kind === 'code' && !!item.note.trim()),
    [items],
  );
  return { comments, thread };
}

export function MessageNotesBar({ onJump }: { onJump?: (note: DraftCodeNote) => void }) {
  const { comments, thread } = useMessageComments();
  const [expanded, setExpanded] = useState(false);
  if (!thread || !comments.length) return null;
  const files = new Set(comments.map((c) => c.filePath)).size;
  const jump =
    onJump ??
    ((note: DraftCodeNote) => emitSurfaceIntent({ type: 'open-file', path: note.filePath, line: note.startLine }));
  return (
    <div className="shrink-0 border-t border-border bg-card px-2">
      {expanded && (
        <div className="max-h-44 overflow-auto">
          {comments.map((c) => (
            <div key={c.id} className="group flex items-center">
              <Button
                size="xs"
                variant="ghost"
                className="min-w-0 flex-1 justify-start"
                data-testid={'comment-jump-' + c.id}
                onClick={() => jump(c)}
              >
                <FadeLabel tooltip={c.filePath}>
                  {c.filePath.split('/').pop()}:{c.startLine}
                </FadeLabel>
                <FadeLabel className="text-muted-foreground">{c.note}</FadeLabel>
              </Button>
              <RowActions>
                <Button
                  size="xs"
                  variant="ghost"
                  data-testid={'comment-remove-' + c.id}
                  onClick={() => useDraftContent.getState().remove(thread, c.id)}
                >
                  Remove
                </Button>
              </RowActions>
            </div>
          ))}
        </div>
      )}
      <Button
        data-testid="message-comments"
        variant="ghost"
        size="xs"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {comments.length} comment{comments.length === 1 ? '' : 's'} in {files} file{files === 1 ? '' : 's'} · In your
        message
      </Button>
    </div>
  );
}
