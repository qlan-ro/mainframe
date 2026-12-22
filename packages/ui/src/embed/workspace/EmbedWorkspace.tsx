import { useEffect, useMemo, useState } from 'react';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { HtmlFileView } from '@/features/chat/tools/html-preview/HtmlFileView';
import { fileName } from '@/features/chat/tools/html-preview/html-path';
import { LiveHtmlFrame } from '@/features/chat/tools/html-preview/LiveHtmlFrame';
import { PreviewLoading } from '@/features/chat/tools/html-preview/PreviewLoading';
import { callWriting, useHtmlPreviewStatus } from '@/features/chat/tools/html-preview/use-html-preview-status';
import { useProjects } from '@/features/sessions/use-projects';
import { fileOpenPaths, isHtmlFile, type FileBases } from '@/lib/files/file-ref';
import { onSurfaceIntent } from '@/store/surface-intents';
import { post } from '../native-bridge';
import { EmbedTabStrip } from './EmbedTabStrip';
import { EMPTY_WORKSPACE, useEmbedWorkspace, type EmbedTab } from './embed-workspace-store';

function FileBody({ chatId, path }: { chatId: string; path: string }) {
  const [failed, setFailed] = useState(false);
  if (!failed)
    return <HtmlFileView chatId={chatId} path={path} title={fileName(path)} onFailure={() => setFailed(true)} />;
  return (
    <div role="alert" className="grid h-full place-content-center justify-items-center gap-3 p-4 text-center">
      <p>This file couldn’t be loaded.</p>
      <Button variant="outline" className="h-11" data-testid="embed-workspace-retry" onClick={() => setFailed(false)}>
        Retry
      </Button>
    </div>
  );
}

/** Where the chat works, so a relative link and an absolute one to a file open the same tab. */
function useChatBases(): FileBases {
  const worktreePath = useChatExtrasSelector((extras) => extras?.state.chatConfig?.worktreePath);
  const projectId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.projectId);
  const projectPath = useProjects().projects.find(({ id }) => id === projectId)?.path;
  return useMemo(() => ({ worktreePath, projectPath }), [worktreePath, projectPath]);
}

interface TabBodyProps {
  chatId: string;
  tab: EmbedTab;
  bases: FileBases;
  status: HtmlPreviewStatus | undefined;
}

/** The file as the chat's agent writes it, and the saved one the rest of the time. */
function TabBody({ chatId, tab, bases, status }: TabBodyProps) {
  const [failed, setFailed] = useState<string>();
  if (!status) return <PreviewLoading />;
  const { path, request } = tab;
  const call = callWriting(status.live, path, bases);
  if (!call || call === failed) return <FileBody key={request} chatId={chatId} path={path} />;
  const onFailure = () => setFailed(call);
  return <LiveHtmlFrame key={call} chatId={chatId} toolCallId={call} title={fileName(path)} onFailure={onFailure} />;
}

/** The files the chat has open, over its transcript. The app draws the way in and out of it. */
export function EmbedWorkspace({ chatId }: { chatId: string }) {
  const { tabs, active, open } = useEmbedWorkspace((state) => state.chats[chatId] ?? EMPTY_WORKSPACE);
  const { openFile, closeFile } = useEmbedWorkspace.getState();
  const bases = useChatBases();
  const status = useHtmlPreviewStatus(tabs.length ? chatId : undefined);
  useEffect(
    () =>
      onSurfaceIntent((intent) => {
        if (intent.type !== 'open-file' || intent.source || !isHtmlFile(intent.path)) return;
        openFile(chatId, fileOpenPaths(intent.path, bases).path);
      }),
    [chatId, openFile, bases],
  );
  useEffect(() => {
    post({ type: 'workspace-state', chatId, open, tabs: tabs.length });
  }, [chatId, open, tabs.length]);
  if (!tabs.length) return null;
  return (
    <section
      aria-label="Workspace"
      data-testid="embed-workspace"
      hidden={!open}
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground"
    >
      <EmbedTabStrip
        tabs={tabs}
        active={active}
        writing={active !== null && callWriting(status?.live ?? null, active, bases) !== undefined}
        onSelect={(path) => useEmbedWorkspace.getState().select(chatId, path)}
        onReload={(path) => openFile(chatId, path)}
        onClose={(path) => closeFile(chatId, path)}
      />
      <div className="relative min-h-0 flex-1">
        {tabs.map((tab) => (
          <div key={tab.path} hidden={tab.path !== active} className="absolute inset-0">
            <TabBody chatId={chatId} tab={tab} bases={bases} status={status} />
          </div>
        ))}
      </div>
    </section>
  );
}
