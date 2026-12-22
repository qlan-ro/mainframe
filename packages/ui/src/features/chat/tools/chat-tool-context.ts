/**
 * Seams that tool cards depend on but that belong to other surfaces.
 *
 * - `useChatId` reads the chat id from the transcript's scope, or the runtime `extras`.
 * - `useOpenFile` emits surface intents; only `layout/` subscribes.
 */
import { useCallback, useContext } from 'react';
import { isHtmlFile } from '@/lib/files/file-ref';
import { useTranscriptScope } from '../messages/turn/transcript-scope';
import { useChatExtras } from '../runtime/chat-extras';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { ChatFileRevealContext, useIntentPath } from './chat-file-bases';

/**
 * The chat the transcript is of, or undefined before the runtime is ready. A
 * sub-agent's tab binds no thread, so the extras there are the chat column's.
 */
export function useChatId(): string | undefined {
  const extras = useChatExtras();
  const scope = useTranscriptScope();
  return scope.chatId ?? extras?.state.chatId;
}

/** Explicit source access or a zero-based position in the file. */
export type OpenFileOptions = { line: number; character: number; source?: true } | { source: true };

export interface OpenFileIntent {
  openFile: (path: string, options?: OpenFileOptions) => void;
  /** Open a diff tab showing pre-resolved original-vs-modified content. */
  openDiff: (path: string, original: string, modified: string) => void;
  revealFile: (path: string) => void;
}

export function useOpenFile(): OpenFileIntent {
  const intentPath = useIntentPath();
  const ownScope = useContext(ChatFileRevealContext);
  // Read off the scope: a file link also renders where there is no chat runtime.
  const { chatId } = useTranscriptScope();
  const openFile = useCallback(
    (path: string, options?: OpenFileOptions) => {
      const resolvedPath = intentPath(path);
      emitSurfaceIntent({
        type: 'open-file',
        path: resolvedPath,
        ...options,
        ...(chatId && isHtmlFile(path) && { chatId }),
      });
    },
    [intentPath, chatId],
  );
  const openDiff = useCallback(
    (path: string, original: string, modified: string) => {
      emitSurfaceIntent({ type: 'open-diff', path: intentPath(path), original, modified });
    },
    [intentPath],
  );
  const revealFile = useCallback(
    (path: string) => {
      const { scopeKey, tree } = useActiveBasesStore.getState();
      const scope = ownScope === undefined && scopeKey && tree ? { scopeKey, daemonId: tree.daemonId } : ownScope;
      if (scope) emitSurfaceIntent({ type: 'reveal-file', path: intentPath(path), scope });
    },
    [intentPath, ownScope],
  );
  return { openFile, openDiff, revealFile };
}
