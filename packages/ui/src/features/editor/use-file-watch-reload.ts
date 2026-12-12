/**
 * useFileWatchReload — subscribes to disk changes for a project file and
 * applies the new content either silently (clean buffer) or via a conflict
 * banner (dirty buffer).
 *
 * Extracted from EditorTab to keep that file under the 300-line limit.
 */
import { useEffect, useState } from 'react';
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

  useEffect(() => {
    if (!enabled || !path) return;

    let cancelled = false;
    const fileContext = projectId ? { projectId, chatId } : undefined;
    daemonWs.subscribeFile(path, fileContext);

    const unregister = daemonWs.onFileChange(path, () => {
      if (!projectId) return;
      getProjectFile(port, projectId, path, chatId)
        .then((content) => {
          if (cancelled) return;
          const buf = useEditorStore.getState().getBuffer(bufferKey);
          if (buf?.dirty) {
            // Dirty buffer: surface the conflict banner.
            setDiskConflict({ diskContent: content });
          } else {
            // Clean buffer: apply silently.
            onSilentReload(content);
            if (viewRef.current) {
              applyValueUpdate(viewRef.current, content);
            }
          }
        })
        .catch((err: unknown) => {
          console.warn('[useFileWatchReload] failed to re-fetch after disk change', err);
        });
    });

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
    setDiskConflict(null);
  };

  return { diskConflict, reload, keepMine };
}
