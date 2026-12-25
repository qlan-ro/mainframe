import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import {
  useDraftContent,
  useDraftItems,
  type DraftCodeNote,
} from '@/features/chat/composer/draft-content/draft-content-store';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { locateNote } from '@/features/review/locate-note';
import type { UseFileNotesResult } from './use-file-notes';

export function useMessageComments() {
  const thread = useActiveThreadId();
  const comments = useDraftItems(thread).filter(
    (item): item is DraftCodeNote => item.kind === 'code' && !!item.note.trim(),
  );
  return { comments, thread };
}

export function useMessageNotes(local: UseFileNotesResult, filePath?: string, source?: string): UseFileNotesResult {
  const { comments, thread } = useMessageComments();
  const add = useAddToDraft();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const saved = comments
    .filter((c) => c.filePath === filePath)
    .flatMap((c) => {
      const position = c.anchor && source !== undefined ? locateNote(c.anchor, source) : undefined;
      if (position?.state === 'gone') return [];
      return [
        {
          ...c,
          ...position,
          text: c.note,
          notice: position?.state === 'changed' ? 'This code has changed since you wrote the comment.' : undefined,
        },
      ];
    });
  const notes = [...local.notes, ...saved];
  const getNotesForLine = (line: number) => notes.filter((n) => line >= n.startLine && line <= n.endLine);
  const isSaved = (id: string) => saved.some((n) => n.id === id);
  const clear = (id: string) =>
    setEdits((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  function editNote(id: string, note: string) {
    if (!filePath || !thread || !note.trim()) return false;
    if (isSaved(id)) {
      useDraftContent.getState().setNote(thread, id, note);
      clear(id);
      return true;
    }
    const item = local.notes.find((n) => n.id === id);
    if (!item) return false;
    const { startLine, endLine, lineContent } = item;
    const anchor = source === undefined ? undefined : { source, startLine, endLine };
    if (!add([{ kind: 'code', filePath, startLine, endLine, lineContent, note, anchor }])) return false;
    local.deleteNote(id);
    return true;
  }
  return {
    ...local,
    notes,
    drafts: { ...local.drafts, ...edits },
    editNote,
    getNotesForLine,
    hasNoteOnLine: (line) => getNotesForLine(line).length > 0,
    setDraft: (id, text) => (isSaved(id) ? setEdits((prev) => ({ ...prev, [id]: text })) : local.setDraft(id, text)),
    deleteNote: (id) => {
      if (thread && isSaved(id)) {
        useDraftContent.getState().remove(thread, id);
        clear(id);
      } else local.deleteNote(id);
    },
  };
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
                <span className="truncate" title={c.filePath}>
                  {c.filePath.split('/').pop()}:{c.startLine}
                </span>
                <span className="truncate text-muted-foreground">{c.note}</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                data-testid={'comment-remove-' + c.id}
                onClick={() => useDraftContent.getState().remove(thread, c.id)}
              >
                Remove
              </Button>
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
