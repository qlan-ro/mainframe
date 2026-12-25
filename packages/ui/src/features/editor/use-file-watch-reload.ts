/**
 * Applies disk changes of an open project file: silently to a clean buffer,
 * through a conflict banner to an unsaved edit of another version. An unsaved
 * edit is also checked when its file opens, for changes made in between.
 */
import { useCallback, useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { EditorView } from '@codemirror/view';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { daemonWs } from '@/lib/daemon/ws-client';
import { getProjectFile } from '@/lib/api/files';
import { applyValueUpdate } from '@/lib/editor/apply-value-update';
import { toFileRef } from '@/lib/files/file-ref';
import { useEditorStore } from '@/store/editor';

export interface DiskConflict {
  /** The new content from disk. */
  diskContent: string;
}

export interface UseFileWatchReloadResult {
  /** Non-null when a dirty-buffer conflict is pending. */
  diskConflict: DiskConflict | null;
  /** True from the file's deletion on disk until it is there again. */
  deletedOnDisk: boolean;
  /** Tells the hook that a save wrote the file. */
  onSaved: () => void;
  /** Apply disk content and clear the conflict banner. */
  reload: () => void;
  /** Dismiss the conflict banner without applying disk content. */
  keepMine: () => void;
}

interface UseFileWatchReloadOptions {
  /** Absolute or relative path as used by the editor. The watcher registers on
   *  this path; D3 maps resolved paths back so the listener fires correctly. */
  path: string;
  bufferKey: string;
  /** False for a file outside the project: it is read-only and not watched. */
  enabled: boolean;
  port: number;
  projectId: string | undefined;
  chatId: string | undefined;
  draftFolder: string | undefined;
  /** Ref to the live EditorView — used to apply updates via applyValueUpdate. */
  viewRef: MutableRefObject<EditorView | null>;
  /** Callback to update the load-state value in the parent when silently reloading. */
  onSilentReload: (content: string) => void;
}

export function useFileWatchReload({
  path,
  bufferKey,
  enabled,
  port,
  projectId,
  chatId,
  draftFolder,
  viewRef,
  onSilentReload,
}: UseFileWatchReloadOptions): UseFileWatchReloadResult {
  const [diskConflict, setDiskConflict] = useState<DiskConflict | null>(null);
  const [deletedOnDisk, setDeletedOnDisk] = useState(false);
  const onSaved = useCallback(() => setDeletedOnDisk(false), []);

  useEffect(() => {
    if (!enabled || !path) return;

    let cancelled = false;
    const fileContext = projectId ? { projectId, chatId } : undefined;
    // The watch takes no folder, so a session without a chat names its file by absolute path.
    const watched = (draftFolder && toFileRef(path, { projectPath: draftFolder }).absolute) || path;
    daemonWs.subscribeFile(watched, fileContext);

    const buffer = () => useEditorStore.getState().getBuffer(bufferKey);
    const readDisk = () => {
      if (!projectId) return;
      getProjectFile(port, projectId, path, folderScope(chatId, draftFolder))
        .then((content) => {
          if (cancelled) return;
          setDeletedOnDisk(false);
          const buf = buffer();
          if (buf?.dirty && buf.value !== content) {
            setDiskConflict(buf.base === content ? null : { diskContent: content });
          } else {
            setDiskConflict(null);
            onSilentReload(content);
            if (viewRef.current) {
              applyValueUpdate(viewRef.current, content);
            }
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (err instanceof Error && err.message === 'File not found') {
            setDiskConflict(null);
            setDeletedOnDisk(true);
            return;
          }
          console.warn('[useFileWatchReload] failed to read the file on disk', err);
        });
    };
    const unregister = daemonWs.onFileChange(watched, readDisk);
    if (buffer()?.dirty) readDisk();

    return () => {
      cancelled = true;
      unregister();
      daemonWs.unsubscribeFile(watched, fileContext);
    };
  }, [bufferKey, path, enabled, port, projectId, chatId, draftFolder, viewRef, onSilentReload]);

  const reload = () => {
    if (!diskConflict) return;
    const content = diskConflict.diskContent;
    setDiskConflict(null);
    onSilentReload(content);
    if (viewRef.current) {
      applyValueUpdate(viewRef.current, content);
    }
  };

  const keepMine = () => {
    if (diskConflict) useEditorStore.getState().rebaseBuffer(bufferKey, diskConflict.diskContent);
    setDiskConflict(null);
  };

  return { diskConflict, deletedOnDisk, onSaved, reload, keepMine };
}
