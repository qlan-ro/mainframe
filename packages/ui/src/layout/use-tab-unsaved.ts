import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { isHtmlFile } from '@/lib/files/file-ref';
import { editorBufferKey, htmlBufferKey, useEditorStore } from '@/store/editor';
import type { RunTab } from '@/store/run-pane';

/** Whether the tab's file has edits that are not saved. */
export function useTabUnsaved({ path, htmlIdentity }: RunTab): boolean {
  const identity = useActiveIdentity();
  const root = identity.worktreePath ?? identity.projectPath;
  const key =
    path &&
    (isHtmlFile(path) && htmlIdentity
      ? htmlBufferKey(htmlIdentity, identity.projectId, root)
      : editorBufferKey(path, identity));
  return useEditorStore((s) => !!key && (s.buffers.get(key)?.dirty ?? false));
}
