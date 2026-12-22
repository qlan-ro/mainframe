import { useEffect, useState } from 'react';
import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { desktopPreviewHtml } from '@/features/url-tab/workspace-html-styles';
import { getExternalFile, getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlPreview } from '@/lib/api/workspace-html';
import { imageMimeForPath } from '@/lib/files/local-image';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { useChatId } from '../tools/chat-tool-context';

export type ChatFile = { image: string } | { document: WorkspaceHtmlPreview };

interface Location {
  projectId?: string;
  chatId?: string;
  path: string;
}

export async function readImage({ projectId, chatId, path }: Location): Promise<string> {
  const content = projectId
    ? (await getFileForView(0, projectId, path, chatId, { base64: true })).content
    : await getExternalFile(0, path, 'base64');
  return `data:${imageMimeForPath(path)};base64,${content}`;
}

async function read({ projectId, chatId, path }: Location, signal: AbortSignal): Promise<ChatFile> {
  if (imageMimeForPath(path)) return { image: await readImage({ projectId, chatId, path }) };
  const document = await getWorkspaceHtmlPreview(projectId ? { projectId, chatId, path } : { path }, signal);
  return { document: 'srcDoc' in document ? { ...document, srcDoc: desktopPreviewHtml(document.srcDoc) } : document };
}

/** A file of the transcript's chat, read once `wanted`. Null when it can't be. */
export function useChatFile(path: string, wanted: boolean): ChatFile | null | undefined {
  const chatId = useChatId();
  const projectId = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    return chat && chat.id === chatId ? chat.projectId : undefined;
  });
  const [file, setFile] = useState<ChatFile | null>();
  useEffect(() => {
    if (!wanted) return;
    const request = new AbortController();
    const { signal } = request;
    void read({ projectId, chatId, path }, signal).then(
      (next) => !signal.aborted && setFile(next),
      () => !signal.aborted && setFile(null),
    );
    return () => request.abort();
  }, [wanted, projectId, chatId, path]);
  return file;
}
