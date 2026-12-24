/**
 * MarkdownEditorTab — a markdown file in the workspace surface with a Preview/Source
 * toggle. Source = the CM6 editor (markdown highlighting, editable); Preview =
 * rendered warm-chrome prose of the live buffer value.
 *
 * A single persistent ViewerShell provides the breadcrumb header and status
 * footer in both modes — the toggle sits in the header's `actions` slot so
 * there is no duplicate chrome bar.
 */
import { useState } from 'react';
import { CmEditorWithComments } from './inline-comments/CmEditorWithComments';
import { useFileTabNotes } from './inline-comments/use-file-notes';
import { MarkdownPreview } from './MarkdownPreview';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import { Segmented } from '@/components/ui/segmented';
import { SaveStatusChip } from './SaveStatusChip';
import { splitMarkdownStatus } from '@/features/viewers/viewer-status';

type Mode = 'edit' | 'preview';

interface MarkdownEditorTabProps {
  value: string;
  path: string;
  onChange: (value: string) => void;
  onSave?: (value: string) => void;
  readOnly?: boolean;
  /** The buffer has edits that are not saved. */
  dirty?: boolean;
}

/** Count words in markdown source (split on whitespace, filter empty). */
function countWords(text: string): number {
  return text.trim() === '' ? 0 : text.trim().split(/\s+/).length;
}

/** Count non-empty lines. */
function countLines(text: string): number {
  return text.split('\n').length;
}

/** In the shell's header row, not a separate sub-bar. */
function HeaderActions({ mode, onMode, dirty }: { mode: Mode; onMode: (mode: Mode) => void; dirty: boolean }) {
  return (
    <>
      <SaveStatusChip dirty={dirty} />
      <Segmented
        size="sm"
        value={mode}
        onChange={onMode}
        options={[
          { id: 'preview', label: 'Preview', testId: 'markdown-mode-preview' },
          { id: 'edit', label: 'Source', testId: 'markdown-mode-edit' },
        ]}
      />
    </>
  );
}

export function MarkdownEditorTab({
  value,
  path,
  onChange,
  onSave,
  readOnly = false,
  dirty = false,
}: MarkdownEditorTabProps) {
  // Markdown opens rendered (Preview) by default — like the other special viewers
  // (svg/csv/image/pdf). Switch to Source to edit.
  const [mode, setMode] = useState<Mode>('preview');
  const { model, submitBar, openNote, openNoteId, handleSendOne } = useFileTabNotes({ filePath: path });

  const { left: status, right: statusRight } = splitMarkdownStatus(countWords(value), countLines(value));

  return (
    <ViewerShell
      path={path}
      status={status}
      statusRight={statusRight}
      actions={<HeaderActions mode={mode} onMode={setMode} dirty={dirty} />}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {submitBar}
        <div className="min-h-0 flex-1">
          {mode === 'edit' ? (
            <CmEditorWithComments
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
            <MarkdownPreview value={value} path={path} notes={{ model, openNoteId, openNote, handleSendOne }} />
          )}
        </div>
      </div>
    </ViewerShell>
  );
}
