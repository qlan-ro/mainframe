/**
 * Applies disk changes of an open project file: silently to a clean buffer,
 * through a conflict banner to an unsaved edit of another version. An unsaved
 * edit is also checked when its file opens, for changes made in between.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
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
  readError: string | null;
  retry: () => void;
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

function useDiskRead(options: UseFileWatchReloadOptions) {
  const { path, bufferKey, port, projectId, chatId, draftFolder, viewRef, onSilentReload } = options;
  const [diskConflict, setDiskConflict] = useState<DiskConflict | null>(null);
  const [deletedOnDisk, setDeletedOnDisk] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const retry = useCallback(async () => {
    if (!projectId) return;
    const request = ++generation.current;
    try {
      const content = await getProjectFile(port, projectId, path, folderScope(chatId, draftFolder));
      if (request !== generation.current) return;
      setDeletedOnDisk(false);
      setReadError(null);
      const buf = useEditorStore.getState().getBuffer(bufferKey);
      if (buf?.dirty && buf.value !== content) {
        setDiskConflict(buf.base === content ? null : { diskContent: content });
      } else {
        setDiskConflict(null);
        onSilentReload(content);
        if (viewRef.current) applyValueUpdate(viewRef.current, content);
      }
    } catch (error) {
      if (request !== generation.current) return;
      const message = error instanceof Error ? error.message : String(error);
      const missing = message === 'File not found';
      setDiskConflict(null);
      setDeletedOnDisk(missing);
      setReadError(missing ? null : message);
    }
  }, [projectId, port, path, chatId, draftFolder, bufferKey, onSilentReload, viewRef]);
  return { diskConflict, setDiskConflict, deletedOnDisk, readError, retry, invalidate };
}

export function useFileWatchReload(options: UseFileWatchReloadOptions): UseFileWatchReloadResult {
  const { path, bufferKey, enabled, projectId, chatId, draftFolder, viewRef, onSilentReload } = options;
  const { diskConflict, setDiskConflict, deletedOnDisk, readError, retry, invalidate } = useDiskRead(options);
  const active = useRef<typeof retry | null>(null);
  useEffect(() => {
    if (!enabled || !path) return;
    active.current = retry;
    const fileContext = projectId ? { projectId, chatId } : undefined;
    const watched = (draftFolder && toFileRef(path, { projectPath: draftFolder }).absolute) || path;
    const unregister = daemonWs.onFileChange(watched, retry);
    daemonWs.subscribeFile(watched, fileContext);
    if (useEditorStore.getState().getBuffer(bufferKey)?.dirty) void retry();
    return () => {
      active.current = null;
      invalidate();
      unregister();
      daemonWs.unsubscribeFile(watched, fileContext);
    };
  }, [bufferKey, path, enabled, projectId, chatId, draftFolder, retry, invalidate]);

  const onSaved = () => {
    if (active.current === retry) void retry();
  };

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

  return { diskConflict, deletedOnDisk, onSaved, readError, retry, reload, keepMine };
}
