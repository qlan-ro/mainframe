/**
 * MarkdownEditorTab — a markdown file in the workspace surface with a Preview/Source
 * toggle. Source = the CM6 editor (markdown highlighting, editable); Preview =
 * rendered warm-chrome prose of the live buffer value.
 *
 * One ViewerShell stays through both, so its bar and its line of facts do too.
 */
import { useRef, useState } from 'react';
import { CmEditorWithComments } from './inline-comments/CmEditorWithComments';
import { useFileTabNotes } from './inline-comments/use-file-notes';
import { MarkdownPreview } from './MarkdownPreview';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import { FindField } from '@/features/workspace-tab/FindTool';
import { ViewChoice } from '@/features/workspace-tab/TabButtons';
import { useDocumentFind } from '@/features/workspace-tab/use-document-find';
import { EDITOR_COMMENT, EditorFind, Unsaved } from './EditorFind';
import { textFacts } from '@/features/viewers/viewer-status';

interface MarkdownEditorTabProps {
  base?: string;
  value: string;
  path: string;
  onChange: (value: string) => void;
  onSave?: (value: string) => void;
  readOnly?: boolean;
  /** The buffer has edits that are not saved. */
  dirty?: boolean;
}

export function MarkdownEditorTab({
  base,
  value,
  path,
  onChange,
  onSave,
  readOnly = false,
  dirty = false,
}: MarkdownEditorTabProps) {
  // Markdown opens rendered (Preview) by default — like the other special viewers
  // (svg/csv/image/pdf). Switch to Source to edit.
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [query, setQuery] = useState('');
  const document = useRef<HTMLDivElement>(null);
  const find = useDocumentFind(document, mode === 'preview' ? query : '', value);
  const { model, openNote, openNoteId } = useFileTabNotes({ filePath: path, source: value });

  const source = mode === 'source';
  return (
    <ViewerShell
      path={path}
      tools={
        <>
          <ViewChoice value={mode} onChange={setMode} testId="markdown" />
          {source ? (
            <EditorFind />
          ) : (
            <FindField testId="markdown" placeholder="Find" value={query} onChange={setQuery} {...find} />
          )}
        </>
      }
      comment={source ? EDITOR_COMMENT : undefined}
      facts={[...textFacts(value), dirty && <Unsaved key="unsaved" />]}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div ref={document} className="min-h-0 flex-1">
          {source ? (
            <CmEditorWithComments
              base={base}
              value={value}
              language="markdown"
              readOnly={readOnly}
              onChange={onChange}
              onSave={onSave}
              path={path}
              filePath={path}
              model={model}
            />
          ) : (
            <MarkdownPreview value={value} path={path} notes={{ model, openNoteId, openNote }} />
          )}
        </div>
      </div>
    </ViewerShell>
  );
}
