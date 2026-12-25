import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { isHtmlFile } from '@/lib/files/file-ref';
import { editorBufferKey, htmlBufferKey, useEditorStore } from '@/store/editor';
import type { RunTab } from '@/store/run-pane';

/** After a file name while the file has edits that are not saved. */
export function UnsavedDot({ tab, path }: { tab: RunTab; path: string }) {
  const identity = useActiveIdentity();
  const key =
    isHtmlFile(path) && tab.htmlIdentity
      ? htmlBufferKey(tab.htmlIdentity, identity.projectId, identity.worktreePath ?? identity.projectPath)
      : editorBufferKey(path, identity);
  const dirty = useEditorStore((s) => s.buffers.get(key)?.dirty ?? false);
  if (!dirty) return null;
  return (
    <span
      data-testid={`workspace-tab-unsaved-${tab.id}`}
      role="img"
      aria-label="Unsaved"
      className="size-1.5 shrink-0 rounded-full bg-foreground"
    />
  );
}
