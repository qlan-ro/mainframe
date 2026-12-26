import { useEffect } from 'react';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { locateNote } from '@/features/review/locate-note';
import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { CmEditorProps } from '../CmEditor';
import { CmEditor } from '../CmEditor';
import { useCommentGutter } from './use-comment-gutter';
import type { UseFileNotesResult } from './use-file-notes';

type CmEditorWithCommentsProps = Omit<CmEditorProps, 'extraExtensions' | 'onViewReady'> & {
  enableComments?: boolean;
  /** Additional CM6 extensions merged with the comment-gutter extensions (e.g. LSP). */
  extraExtensions?: Extension[];
  /** Called with the live EditorView once mounted; forwarded to parent for context-menu use. */
  onViewReady?: (view: EditorView) => void;

  filePath?: string;
  /** What the editor holds now, when `value` is only the text it was opened with. */
  liveText?: string;
  /** A note set owned above this editor (markdown/CSV/SVG Source mode); see useCommentGutter. */
  model?: UseFileNotesResult;
};

export function CmEditorWithComments({
  enableComments = true,
  extraExtensions,
  onViewReady,
  filePath,
  model,
  liveText,
  ...editorProps
}: CmEditorWithCommentsProps) {
  const thread = useActiveThreadId();
  const source = liveText ?? editorProps.value;
  useEffect(() => {
    if (!enableComments || !thread || !filePath) return;
    for (const item of draftItemsOf(thread)) {
      if (item.kind === 'code' && item.anchor && item.filePath === filePath)
        useDraftContent.getState().locate(thread, item.id, locateNote(item.anchor, source));
    }
  }, [thread, filePath, source, enableComments]);
  const { commentExtensions, handleViewReady, commentsBar, portals } = useCommentGutter({
    source,
    enableComments,
    extraExtensions,
    onViewReady,
    filePath,
    model,
  });

  return (
    <>
      <CmEditor {...editorProps} extraExtensions={commentExtensions} onViewReady={handleViewReady} />
      {portals}
      {commentsBar}
    </>
  );
}
