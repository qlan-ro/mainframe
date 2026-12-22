import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { WorkspaceDocument } from '@/features/url-tab/WorkspaceDocument';
import { desktopPreviewHtml } from '@/features/url-tab/workspace-html-styles';
import { getWorkspaceHtmlPreview } from '@/lib/api/workspace-html';
import { toFileRef } from '@/lib/files/file-ref';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { PreviewLoading } from './PreviewLoading';

/** The project a chat's relative paths are in, when that chat is the transcript's own. */
function useProjectId(chatId: string | undefined): string | undefined {
  return useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    return chat && chat.id === chatId ? chat.projectId : undefined;
  });
}

export function HtmlFileView({
  chatId,
  path,
  title,
  onFailure,
}: {
  chatId: string | undefined;
  path: string;
  title: string;
  onFailure: () => void;
}) {
  const projectId = useProjectId(chatId);
  const [document, setDocument] = useState<WorkspaceHtmlPreview>();
  const [ready, setReady] = useState(false);
  const failure = useRef(onFailure);
  useLayoutEffect(() => {
    failure.current = onFailure;
  });
  useEffect(() => {
    const controller = new AbortController();
    const file = toFileRef(path, {}).relative;
    const target = projectId ? { projectId, chatId, path: file } : { path: file };
    void getWorkspaceHtmlPreview(target, controller.signal).then(
      (next) => {
        if (controller.signal.aborted) return;
        setDocument('srcDoc' in next ? { ...next, srcDoc: desktopPreviewHtml(next.srcDoc) } : next);
      },
      () => !controller.signal.aborted && failure.current(),
    );
    return () => controller.abort();
  }, [projectId, chatId, path]);
  return (
    <div className="relative size-full">
      {document && (
        <WorkspaceDocument document={document} title={title} onReady={() => setReady(true)} onFailure={onFailure} />
      )}
      {!ready && <PreviewLoading />}
    </div>
  );
}
