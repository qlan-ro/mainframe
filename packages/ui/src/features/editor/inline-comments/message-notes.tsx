import { ChevronDown, MessageSquare, X } from 'lucide-react';
import { cn } from '@/lib/utils';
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

const STATE_WORDS = { changed: 'This line has changed', gone: 'This line is gone' };

const byPlace = (a: DraftCodeNote, b: DraftCodeNote) =>
  a.filePath.localeCompare(b.filePath) || a.startLine - b.startLine;

function MessageNote({ note, onJump, onRemove }: { note: DraftCodeNote; onJump: () => void; onRemove: () => void }) {
  const { id, filePath, startLine, locationState = 'here' } = note;
  return (
    <div className="group col-span-3 grid grid-cols-subgrid items-center rounded-md hover:bg-muted">
      <button
        type="button"
        data-testid={'comment-jump-' + id}
        className="col-span-2 grid min-w-0 grid-cols-subgrid items-center rounded-md py-1 pl-2 text-left text-xs focus-visible:focus-line-inset"
        onClick={onJump}
      >
        <FadeLabel className="font-mono text-muted-foreground" tooltip={filePath}>
          {filePath.split('/').pop()}:{startLine}
        </FadeLabel>
        <span className="flex min-w-0 items-center gap-2">
          <FadeLabel className="flex-1">{note.note}</FadeLabel>
          {locationState !== 'here' && (
            <span className="shrink-0 text-muted-foreground">{STATE_WORDS[locationState]}</span>
          )}
        </span>
      </button>
      <RowActions className="pr-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Remove comment"
          data-testid={'comment-remove-' + id}
          onClick={onRemove}
        >
          <X />
        </Button>
      </RowActions>
    </div>
  );
}

const openAtLine = ({ filePath, startLine }: DraftCodeNote) =>
  emitSurfaceIntent({ type: 'open-file', path: filePath, line: startLine });

/** The comments of all files in the message. A press goes to the code. */
export function MessageNotesList({ onJump = openAtLine }: { onJump?: (note: DraftCodeNote) => void }) {
  const { comments, thread } = useMessageComments();
  if (!thread) return null;
  return (
    <div className="grid max-h-44 grid-cols-[fit-content(40%)_minmax(0,1fr)_auto] gap-x-3 overflow-auto">
      {[...comments].sort(byPlace).map((c) => (
        <MessageNote
          key={c.id}
          note={c}
          onJump={() => onJump(c)}
          onRemove={() => useDraftContent.getState().remove(thread, c.id)}
        />
      ))}
    </div>
  );
}

export function MessageNotesBar({ onJump }: { onJump?: (note: DraftCodeNote) => void }) {
  const { comments, thread } = useMessageComments();
  const [expanded, setExpanded] = useState(false);
  if (!thread || !comments.length) return null;
  const files = new Set(comments.map((c) => c.filePath)).size;
  return (
    <div className="shrink-0 border-t border-border bg-card px-1.5 py-1">
      {expanded && (
        <div className="pb-1">
          <MessageNotesList onJump={onJump} />
        </div>
      )}
      <Button
        data-testid="message-comments"
        variant="ghost"
        size="xs"
        className="font-normal text-muted-foreground"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <MessageSquare className="text-primary" aria-hidden />
        {comments.length} comment{comments.length === 1 ? '' : 's'} in {files} file{files === 1 ? '' : 's'} · In your
        message
        <ChevronDown aria-hidden className={cn(!expanded && 'rotate-180')} />
      </Button>
    </div>
  );
}
