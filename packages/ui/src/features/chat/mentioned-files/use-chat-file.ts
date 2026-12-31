import { useEffect, useState } from 'react';
import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { desktopPreviewHtml } from '@/features/url-tab/workspace-html-styles';
import { getExternalFile, getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlPreview } from '@/lib/api/workspace-html';
import { imageMimeForPath } from '@/lib/files/local-image';
import { isHtmlFile } from '@/lib/files/file-ref';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { useChatId } from '../tools/chat-tool-context';

export type ChatFile = { image: string } | { document: WorkspaceHtmlPreview } | { text: string };

interface Location {
  projectId?: string;
  /** Without a project: only for a chat known to have none. */
  chatId?: string;
  path: string;
}

async function readContent({ projectId, chatId, path }: Location, base64: boolean): Promise<string> {
  if (!projectId) return getExternalFile(0, path, base64 ? 'base64' : undefined, chatId);
  return (await getFileForView(0, projectId, path, chatId, { base64 })).content;
}

async function read({ projectId, chatId, path }: Location, signal: AbortSignal): Promise<ChatFile> {
  const mime = imageMimeForPath(path);
  if (mime) return { image: `data:${mime};base64,${await readContent({ projectId, chatId, path }, true)}` };
  if (!isHtmlFile(path)) return { text: await readContent({ projectId, chatId, path }, false) };
  const document = await getWorkspaceHtmlPreview({ projectId, chatId, path }, signal);
  return { document: 'srcDoc' in document ? { ...document, srcDoc: desktopPreviewHtml(document.srcDoc) } : document };
}

/** A file of the transcript's chat, read once `wanted`. Null when it can't be. */
export function useChatFile(path: string, wanted: boolean): { file: ChatFile | null | undefined; retry: () => void } {
  const chatId = useChatId();
  const projectId = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    return chat && chat.id === chatId && !chat.noProject ? chat.projectId : undefined;
  });
  const noProject = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    return chat?.id === chatId && chat?.noProject;
  });
  const scopeId = projectId || noProject ? chatId : undefined;
  const [file, setFile] = useState<ChatFile | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const request = new AbortController();
    const { signal } = request;
    void read({ projectId, chatId: scopeId, path }, signal).then(
      (next) => !signal.aborted && setFile(next),
      () => !signal.aborted && setFile(null),
    );
    return () => request.abort();
  }, [wanted, projectId, scopeId, path, attempt]);
  const retry = () => {
    setFile(undefined);
    setAttempt((n) => n + 1);
  };
  return { file, retry };
}
