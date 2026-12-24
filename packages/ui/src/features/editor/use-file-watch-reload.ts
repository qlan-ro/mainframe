/**
 * Applies disk changes of an open project file: silently to a clean buffer,
 * through a conflict banner to an unsaved edit of another version. An unsaved
 * edit is also checked when its file opens, for changes made in between.
 */
import { useCallback, useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { EditorView } from '@codemirror/view';
import { daemonWs } from '@/lib/daemon/ws-client';
import { getProjectFile } from '@/lib/api/files';
import { applyValueUpdate } from '@/lib/editor/apply-value-update';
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
  /** Set to true when a real project context is available. When false the
   *  watcher is not registered (no-project / Tauri-bridge fallback mode). */
  enabled: boolean;
  port: number;
  projectId: string | undefined;
  chatId: string | undefined;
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
    daemonWs.subscribeFile(path, fileContext);

    const buffer = () => useEditorStore.getState().getBuffer(bufferKey);
    const readDisk = () => {
      if (!projectId) return;
      getProjectFile(port, projectId, path, chatId)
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
    const unregister = daemonWs.onFileChange(path, readDisk);
    if (buffer()?.dirty) readDisk();

    return () => {
      cancelled = true;
      unregister();
      daemonWs.unsubscribeFile(path, fileContext);
    };
  }, [bufferKey, path, enabled, port, projectId, chatId, viewRef, onSilentReload]);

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
