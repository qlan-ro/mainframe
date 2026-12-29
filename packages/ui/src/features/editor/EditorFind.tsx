import { Search } from 'lucide-react';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { commentOnPressedLine, commentOnSelection, findInEditor } from './editor-tools';

/** How a tab with an editor in it comments. */
export const EDITOR_COMMENT = {
  hint: 'Comment on a line or on the selection',
  pick: commentOnPressedLine,
  now: commentOnSelection,
};

/** Opens the editor's own search. */
export function EditorFind() {
  return (
    <TabTool
      worded
      icon={Search}
      label="Find"
      testId="editor-find"
      onClick={(event) => findInEditor(event.currentTarget.closest<HTMLElement>('[data-tab-frame]'))}
    />
  );
}

/** Below a file with edits that are not saved. */
export function Unsaved() {
  return (
    <span data-testid="editor-save-status" className="shrink-0">
      unsaved
    </span>
  );
}
