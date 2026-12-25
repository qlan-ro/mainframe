import { useCallback, useEffect, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { addCommentEffect, buildCommentGutter, commentField } from './comment-gutter';
import { SourceTabNotes, useFileNotes, type UseFileNotesResult } from './use-file-notes';
import { InlineCommentWidget } from './InlineCommentWidget';
import { resolveCommentRange } from './resolve-comment-range';
import { useMessageNotes, MessageNotesBar } from './message-notes';
import { Button } from '@/components/ui/button';
import { useCommentPortals } from './use-comment-portals';
import { useCommentViewSync } from './use-comment-view-sync';
export interface UseCommentGutterOptions {
  /** When false, no gutter is installed and no submit bar renders. Default true. */
  enableComments?: boolean;
  /** Additional CM6 extensions merged BEFORE the comment gutter (e.g. LSP). */
  extraExtensions?: Extension[];
  /** Forwarded to the parent once the hosting EditorView mounts. */
  onViewReady?: (view: EditorView) => void;
  /** File path for the review send; when absent, submit is a no-op with a warning. */
  filePath?: string;
  /**
   * A note set owned above this view (markdown/CSV/SVG lifted hosts). When
   * provided, this hook seeds/reconciles the CM gutter from it instead of
   * creating its own, and renders no submit bar — the lifted host renders its
   * own NotesSubmitBar once for the whole file tab.
   */
  model?: UseFileNotesResult;
  source?: string;
}

export interface UseCommentGutterResult {
  /** Extensions to install on the hosting view (LSP + comment gutter). */
  commentExtensions: Extension[];
  /** Pass to the host view's `onViewReady` so gutter callbacks resolve the view. */
  handleViewReady: (view: EditorView) => void;
  /** The "Submit review" bar (or null when there are no comments). */
  submitBar: ReactNode;
  /** The open per-comment widget portals. */
  portals: ReactNode;
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useCommentGutter({
  enableComments = true,
  extraExtensions,
  onViewReady,
  filePath,
  model: injectedModel,
  source,
}: UseCommentGutterOptions): UseCommentGutterResult {
  const { viewRef, view, handleViewReady } = useGutterView(onViewReady);
  const tabModel = useContext(SourceTabNotes);
  const ownModel = useFileNotes();
  const local = useMessageNotes(tabModel ?? ownModel, filePath, source);
  const model = injectedModel ?? local;
  const addRef = useRef(model.addNote);
  addRef.current = model.addNote;
  const addComment = useCallback<UseFileNotesResult['addNote']>((params) => addRef.current(params), []);
  const { portalEntries, openPortalForWidget, closePortal } = useCommentPortals();
  const { writeBackExtension } = useCommentViewSync({ view, model: enableComments ? model : undefined });
  const { onAddComment, onOpenComment } = useGutterActions(viewRef, addComment, openPortalForWidget);
  const commentExtensions = useMemo<Extension[]>(() => {
    const gutter = enableComments ? [buildCommentGutter({ onAddComment, onOpenComment })] : [];
    return [...(extraExtensions ?? []), ...gutter, writeBackExtension];
  }, [enableComments, extraExtensions, onAddComment, onOpenComment, writeBackExtension]);

  const submitBar = !injectedModel && enableComments ? <MessageNotesBar /> : null;
  const portals = useNoteRows(view, model, portalEntries, closePortal, onOpenComment);
  return { commentExtensions, handleViewReady, submitBar, portals };
}

function useGutterView(onViewReady: UseCommentGutterOptions['onViewReady']) {
  const viewRef = useRef<EditorView | null>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const onViewReadyRef = useRef(onViewReady);
  useLayoutEffect(() => {
    onViewReadyRef.current = onViewReady;
  }, [onViewReady]);

  const handleViewReady = useCallback((readyView: EditorView) => {
    viewRef.current = readyView;
    setView(readyView);
    onViewReadyRef.current?.(readyView);
  }, []);
  return { view, viewRef, handleViewReady };
}

function useNoteRows(
  view: EditorView | null,
  model: UseFileNotesResult,
  entries: ReturnType<typeof useCommentPortals>['portalEntries'],
  close: (id: string) => void,
  open: (id: string) => void,
) {
  const [, refresh] = useState(0);
  const ids = JSON.stringify(model.notes.map((n) => n.id));
  useEffect(() => {
    if (view) refresh((n) => n + 1);
  }, [view, ids]);
  return model.notes.map((comment) => {
    const { id } = comment;
    const hostElement = view?.state.field(commentField, false)?.widgets.get(id)?.hostElement;
    if (!hostElement) return null;
    const text = model.drafts[id] ?? comment.text;
    const remove = () => {
      model.deleteNote(id);
      close(id);
    };
    if (!entries.some((p) => p.commentId === id))
      return createPortal(
        <div className="group flex items-center bg-muted px-2 font-sans">
          <Button
            variant="ghost"
            size="xs"
            data-testid={'editor-note-' + id}
            className="min-w-0 flex-1 justify-start"
            onClick={() => open(id)}
          >
            <span className="truncate">{text || 'Continue comment'}</span>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            data-testid={'editor-note-remove-' + id}
            aria-label="Remove comment"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={remove}
          >
            ×
          </Button>
        </div>,
        hostElement,
        id,
      );
    return createPortal(
      <InlineCommentWidget
        text={text}
        lineNumber={comment?.startLine}
        endLine={comment?.endLine}
        lineContent={comment?.lineContent}
        notice={comment?.notice}
        onTextChange={(t) => model.setDraft(id, t)}
        onSave={() => {
          if (model.editNote(id, text) !== false) close(id);
        }}
        onClose={() => (text.trim() || comment.text.trim() ? close(id) : remove())}
        onDelete={remove}
      />,
      hostElement,
      id,
    );
  });
}

function useGutterActions(
  viewRef: React.RefObject<EditorView | null>,
  addComment: UseFileNotesResult['addNote'],
  openPortalForWidget: ReturnType<typeof useCommentPortals>['openPortalForWidget'],
) {
  const onOpenComment = useCallback(
    (id: string) => {
      const widget = viewRef.current?.state.field(commentField).widgets.get(id);
      if (widget) openPortalForWidget(id, widget);
    },
    [openPortalForWidget, viewRef],
  );

  const onAddComment = useCallback(
    (line: number, end?: number) => {
      const view = viewRef.current;
      if (!view) return;
      const { state } = view;
      const start = Math.min(line, end ?? line);
      const last = Math.max(line, end ?? line);
      const { startLine, endLine, lineContent } =
        end === undefined
          ? resolveCommentRange(state, line)
          : {
              startLine: start,
              endLine: last,
              lineContent:
                last - start >= 50 ? '' : state.sliceDoc(state.doc.line(start).from, state.doc.line(last).to),
            };
      const id = addComment({ startLine, endLine, lineContent });
      view.dispatch({ effects: [addCommentEffect.of({ id, line: endLine, startLine, text: '' })] });
      onOpenComment(id);
    },
    [addComment, onOpenComment, viewRef],
  );

  return { onAddComment, onOpenComment };
}
