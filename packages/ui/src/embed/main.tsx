import { DelegatedGateSessions } from '@/features/chat/gates/delegated-gate-sessions';
import { useDelegatedGateSessions } from './use-delegated-gate-sessions';
import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { EmbedFind, applyFindCommand } from './EmbedFind';
import { useEffect, useRef } from 'react';
import { NativeMessageActions } from '@/features/chat/messages/native-message-actions';
import { TranscriptQuoteContext } from '@/features/chat/messages/use-quote-message';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AssistantRuntimeProvider } from '@assistant-ui/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { seedAdaptersFor } from '@/store/adapters-seed';
import { daemonWs } from '@/lib/daemon/ws-client';
import { embedConfig } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { installBridge, post } from './native-bridge';
import { restrictNavigation } from './navigation';
import '../styles/app.css';
import { installTouchTranscript } from './touch-transcript';

declare global {
  interface Window {
    mainframeTranscriptConfig?: unknown;
    mainframeTranscriptBookmark?: (id: string) => void;
  }
}

let actionSequence = 0;

function Transcript({ controller, port }: { controller: AcpChatController; port: number }) {
  const runtime = useChatThreadRuntime(controller, port, { active: true, ownsComposer: false });
  const items = useDelegatedGateSessions(port, controller.getState().chatId);
  const pending = useRef<{ id: string; toggle: () => void } | undefined>(undefined);
  useEffect(() => {
    window.mainframeTranscriptBookmark = (id) => {
      if (pending.current?.id !== id) return;
      const { toggle } = pending.current;
      pending.current = undefined;
      toggle();
    };
    return () => {
      delete window.mainframeTranscriptBookmark;
    };
  }, []);
  return (
    <DaemonPortProvider port={port}>
      <AssistantRuntimeProvider runtime={runtime}>
        <TooltipProvider>
          <TranscriptQuoteContext.Provider
            value={(text) => post({ type: 'quote', chatId: controller.getState().chatId, text })}
          >
            <NativeMessageActions.Provider
              value={({ text, markdown, bookmark }) => {
                const id = String(++actionSequence);
                pending.current = bookmark ? { id, toggle: bookmark.toggle } : undefined;
                post({
                  type: 'message-actions',
                  chatId: controller.getState().chatId,
                  text,
                  markdown,
                  bookmark: bookmark
                    ? { id, label: bookmark.label === 'Bookmark turn' ? 'Bookmark turn' : 'Remove turn bookmark' }
                    : undefined,
                });
              }}
            >
              <NativeSessionNavigation.Provider
                value={(targetChatId, kind) =>
                  post({ type: 'open-session', chatId: controller.getState().chatId, targetChatId, kind })
                }
              >
                <DelegatedGateSessions.Provider value={{ chatId: controller.getState().chatId, items }}>
                  <ChatThread nativeComposer header={<EmbedFind chatId={controller.getState().chatId} />} />
                </DelegatedGateSessions.Provider>
                <Toaster position="bottom-center" />
              </NativeSessionNavigation.Provider>
            </NativeMessageActions.Provider>
          </TranscriptQuoteContext.Provider>
        </TooltipProvider>
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
}

function boot() {
  installTouchTranscript();
  const injected = window.mainframeTranscriptConfig;
  delete window.mainframeTranscriptConfig;
  const container = document.getElementById('root')!;
  container.dataset.chatColumn = '';
  const root = createRoot(container);
  let current: AcpChatController | undefined;
  let port: number;
  const openChat = (chatId: string) => {
    const previous = current;
    const controller = new AcpChatController(chatId, port, daemonWs);
    flushSync(() => root.render(<Transcript key={chatId} controller={controller} port={port} />));
    previous?.dispose();
    current = controller;
    return controller;
  };
  const parsed = embedConfig.safeParse(injected);
  if (injected !== undefined && !parsed.success) post({ type: 'error', code: 'invalid-config' });
  installBridge({
    find: applyFindCommand,
    initialConfig: parsed.success ? parsed.data : undefined,
    openChat: (chatId) => (current?.getState().chatId === chatId ? current : openChat(chatId)),
    init: (config) => {
      const url = new URL(config.endpoint);
      port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
      restrictNavigation(url, (href) => post({ type: 'open-link', url: href }));
      document.documentElement.classList.toggle('dark', config.theme === 'dark');
      document.documentElement.style.fontSize = `${config.fontScale * 100}%`;
      setActiveDaemon({
        id: 'embed',
        kind: 'remote',
        label: 'Paired daemon',
        baseUrl: url.origin,
        token: config.token,
      });
      daemonWs.setPort(port);
      daemonWs.connect();
      seedAdaptersFor(port);
      return openChat(config.chatId);
    },
  });
  post({ type: 'ready' });
}

boot();
