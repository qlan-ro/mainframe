import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { addCommentEffect, buildCommentGutter, commentField } from './comment-gutter';
import { setOpenComments } from './comment-range';
import { useFileNotes, type UseFileNotesResult } from './use-file-notes';
import { InlineCommentWidget } from './InlineCommentWidget';
import { resolveCommentRange } from './resolve-comment-range';
import { MessageNotesBar } from './message-notes';
import { NoteRow } from './NoteRow';
import { useCommentPortals } from './use-comment-portals';
import { useCommentViewSync } from './use-comment-view-sync';
export interface UseCommentGutterOptions {
  enableComments?: boolean;
  /** Additional CM6 extensions merged BEFORE the comment gutter (e.g. LSP). */
  extraExtensions?: Extension[];
  /** Forwarded to the parent once the hosting EditorView mounts. */
  onViewReady?: (view: EditorView) => void;

  filePath?: string;

  model?: UseFileNotesResult;
  /** The text on screen, with edits that are not saved. */
  source?: string;
}

export interface UseCommentGutterResult {
  /** Extensions to install on the hosting view (LSP + comment gutter). */
  commentExtensions: Extension[];
  /** Pass to the host view's `onViewReady` so gutter callbacks resolve the view. */
  handleViewReady: (view: EditorView) => void;

  commentsBar: ReactNode;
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
  const ownModel = useFileNotes({ filePath, source });
  const model = injectedModel ?? ownModel;
  const { portalEntries, openPortalForWidget, closePortal } = useCommentPortals();
  const widgets = useCommentViewSync({ view, model: enableComments ? model : undefined, source });
  const { onAddComment, onOpenComment } = useGutterActions(viewRef, model, openPortalForWidget);
  const commentExtensions = useMemo<Extension[]>(() => {
    const gutter = enableComments ? [buildCommentGutter({ onAddComment, onOpenComment })] : [];
    return [...(extraExtensions ?? []), ...gutter];
  }, [enableComments, extraExtensions, onAddComment, onOpenComment]);

  const { dropBlank } = model;
  useEffect(() => dropBlank, [dropBlank]);

  useEffect(() => {
    view?.dispatch({ effects: setOpenComments.of(portalEntries.map(({ commentId }) => commentId)) });
  }, [view, portalEntries]);

  const commentsBar = !injectedModel && enableComments ? <MessageNotesBar /> : null;
  const portals = useNoteRows(view, widgets, model, portalEntries, closePortal, onOpenComment);
  return { commentExtensions, handleViewReady, commentsBar, portals };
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
  widgets: ReturnType<typeof useCommentViewSync>,
  model: UseFileNotesResult,
  entries: ReturnType<typeof useCommentPortals>['portalEntries'],
  close: (id: string) => void,
  open: (id: string) => void,
) {
  return model.notes.map((note) => {
    const { id } = note;
    const hostElement = widgets.get(id)?.hostElement;
    if (!hostElement) return null;
    // The pressed control goes away, and the keyboard would end up outside the editor.
    const done = () => {
      close(id);
      view?.focus();
    };
    const add = () => void (model.addToMessage(id) && done());
    const remove = () => {
      model.deleteNote(id);
      done();
    };
    const row = <NoteRow note={note} onOpen={() => open(id)} onAdd={add} onRemove={remove} />;
    const card = (
      <InlineCommentWidget
        text={note.text}
        lineNumber={note.startLine}
        endLine={note.endLine}
        lineContent={note.lineContent}
        notice={note.notice}
        onTextChange={(text) => model.setText(id, text)}
        onSave={add}
        onClose={() => {
          model.closeNote(id);
          done();
        }}
        onDelete={remove}
      />
    );
    return createPortal(entries.some((p) => p.commentId === id) ? card : row, hostElement, id);
  });
}

function useGutterActions(
  viewRef: React.RefObject<EditorView | null>,
  { addNote }: UseFileNotesResult,
  openPortalForWidget: ReturnType<typeof useCommentPortals>['openPortalForWidget'],
) {
  const addRef = useRef(addNote);
  useLayoutEffect(() => {
    addRef.current = addNote;
  }, [addNote]);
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
      const id = addRef.current({ startLine, endLine, lineContent, source: state.doc.toString() });
      view.dispatch({ effects: [addCommentEffect.of({ id, line: endLine, startLine, text: '' })] });
      onOpenComment(id);
    },
    [onOpenComment, viewRef],
  );

  return { onAddComment, onOpenComment };
}
