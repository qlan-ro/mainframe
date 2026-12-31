/**
 * Where a transcript's own files are. The chat column needs none: the open-file
 * intents resolve against the active session, which is the conversation. A chat
 * in a workspace tab can be another worktree's or project's, where the same
 * relative path is a different file, so its paths leave the tab absolute. So do
 * those of a chat without a project, wherever it is shown.
 */
import { createContext, useCallback, useContext } from 'react';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { toFileRef, type FileBases } from '@/lib/files/file-ref';
import type { FileRevealScope } from '@/store/surface-intents';

export const ChatFileRevealContext = createContext<FileRevealScope | null | undefined>(undefined);
export const ChatFileBasesContext = createContext<FileBases | null>(null);

/** What a transcript's paths are relative to: its own chat's files, or the active session's. */
export function useFileBases(): FileBases {
  const active = useActiveBasesStore((s) => s.bases);
  return useContext(ChatFileBasesContext) ?? active;
}

/** The folder the chat works in; undefined when that isn't known, also beside an open session with one. */
export function useWorkingFolder(): string | undefined {
  const active = useActiveBasesStore((s) => s.bases);
  const inTab = useContext(ChatFileRevealContext) !== undefined;
  const bases = useContext(ChatFileBasesContext) ?? (inTab ? {} : active);
  return bases.worktreePath ?? bases.projectPath;
}

/** The path to open or read a file by: absolute in a transcript with bases of its own, as given otherwise. */
export function useIntentPath(): (path: string) => string {
  const bases = useContext(ChatFileBasesContext);
  return useCallback((path: string) => (bases == null ? path : (toFileRef(path, bases).absolute ?? path)), [bases]);
}
