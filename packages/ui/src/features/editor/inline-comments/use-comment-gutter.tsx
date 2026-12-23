/**
 * useCommentGutter — editor-agnostic inline-comment orchestration.
 *
 * Owns the whole comment concern independent of WHICH CodeMirror view hosts it:
 *   1. useInlineComments — comment data model (add/edit/delete/query)
 *   2. buildCommentGutter — CM6 gutter extension with click-to-add / click-to-open
 *   3. Per-comment portal — rendered into stable host <div>s that CM6 block
 *      widget decorations inject below each commented line.
 *
 * The consumer wires the returned `commentExtensions` into a view (the code
 * editor's compartment, or the diff editor's modified pane) and forwards
 * `handleViewReady` so the gutter callbacks can resolve the live EditorView. It
 * then renders `submitBar` above the view and `portals` alongside it. This lets
 * both CmEditorWithComments and CmDiffEditorWithComments share one implementation.
 */
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { addCommentEffect, buildCommentGutter, commentField } from './comment-gutter';
import { SourceTabNotes, useFileNotes, type UseFileNotesResult } from './use-file-notes';
import { InlineCommentWidget } from './InlineCommentWidget';
import { resolveCommentRange } from './resolve-comment-range';
import { useReviewActions } from './use-review-actions';
import { useCommentPortals } from './use-comment-portals';
import { useCommentViewSync } from './use-comment-view-sync';
import { SubmitReviewBar } from './SubmitReviewBar';

// ── Types ────────────────────────────────────────────────────────────────────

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
  /** Offer Send on each note. Off where the notes only go together. Default true. */
  canSendOne?: boolean;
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
  canSendOne = true,
}: UseCommentGutterOptions): UseCommentGutterResult {
  const { viewRef, view, handleViewReady } = useGutterView(onViewReady);
  const tabModel = useContext(SourceTabNotes);
  const ownModel = useFileNotes();
  const model = injectedModel ?? tabModel ?? ownModel;
  const { notes: comments, addNote: addComment, drafts: draftTexts } = model;

  const { portalEntries, openPortalForWidget, closePortal } = useCommentPortals();
  const { writeBackExtension } = useCommentViewSync({ view, model: injectedModel ?? tabModel });

  const { handleSubmitReview, handleSendOne, removeComment } = useReviewActions({
    filePath,
    model,
    viewRef,
    closePortal,
  });

  const { onAddComment, onOpenComment } = useGutterActions(viewRef, addComment, openPortalForWidget);
  const commentExtensions = useMemo<Extension[]>(() => {
    const gutter = enableComments ? [buildCommentGutter({ onAddComment, onOpenComment })] : [];
    return [...(extraExtensions ?? []), ...gutter, writeBackExtension];
  }, [enableComments, extraExtensions, onAddComment, onOpenComment, writeBackExtension]);

  const filledCount = comments.filter((c) => {
    const draft = draftTexts[c.id];
    const text = draft !== undefined ? draft : c.text;
    return text.trim().length > 0;
  }).length;

  const showSubmitBar = !injectedModel && enableComments && comments.length > 0;

  const submitBar = showSubmitBar ? (
    <SubmitReviewBar count={comments.length} filledCount={filledCount} onSubmit={handleSubmitReview} />
  ) : null;

  const portals = commentPortals(
    model,
    portalEntries,
    closePortal,
    removeComment,
    canSendOne ? handleSendOne : undefined,
  );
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

function commentPortals(
  model: UseFileNotesResult,
  entries: ReturnType<typeof useCommentPortals>['portalEntries'],
  close: (id: string) => void,
  remove: (id: string) => void,
  send: ((id: string) => Promise<void>) | undefined,
) {
  return entries.map(({ commentId: id, hostElement }) => {
    const comment = model.notes.find((c) => c.id === id);
    const text = model.drafts[id] ?? comment?.text ?? '';
    return createPortal(
      <InlineCommentWidget
        text={text}
        lineNumber={comment?.startLine}
        endLine={comment?.endLine}
        lineContent={comment?.lineContent}
        notice={comment?.notice}
        onTextChange={(t) => model.setDraft(id, t)}
        onSave={() => {
          model.editNote(id, text);
          close(id);
        }}
        onClose={() => (text.trim() ? close(id) : remove(id))}
        onDelete={() => remove(id)}
        onSend={send && (() => send(id))}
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
    (line: number) => {
      const view = viewRef.current;
      if (!view) return;
      const { startLine, endLine, lineContent } = resolveCommentRange(view.state, line);
      const id = addComment({ startLine, endLine, lineContent });
      view.dispatch({ effects: [addCommentEffect.of({ id, line: endLine, startLine, text: '' })] });
      onOpenComment(id);
    },
    [addComment, onOpenComment, viewRef],
  );

  return { onAddComment, onOpenComment };
}
