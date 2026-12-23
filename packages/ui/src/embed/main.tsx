import { DelegatedGateSessions } from '@/features/chat/gates/delegated-gate-sessions';
import { useDelegatedGateSessions } from './use-delegated-gate-sessions';
import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { ChatFileBases } from './ChatFileBases';
import { NativeActions } from './NativeActions';
import { EmbedBotExchanges } from './EmbedBotExchanges';
import { EmbedFileDialog } from './EmbedFileDialog';
import { EmbedFind, applyFindCommand } from './EmbedFind';
import { TranscriptQuoteContext } from '@/features/chat/messages/use-quote-message';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AssistantRuntimeProvider } from '@assistant-ui/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { TranscriptThread } from '@/features/chat/thread/TranscriptThread';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { setRulesSource } from '@/features/projects/turn-context';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { installPortTunnelSubscriber } from '@/store/port-tunnels';
import { seedPortTunnels } from '@/store/port-tunnels-seed';
import { reseedOnReconnect } from '../app/reseed-on-reconnect';
import { seedAdaptersFor } from '@/store/adapters-seed';
import { daemonWs } from '@/lib/daemon/ws-client';
import { embedConfig } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { embedChats } from './embed-chats';
import { askHostForRules, receiveRules } from './host-rules';
import { installBridge, post } from './native-bridge';
import { restrictNavigation } from './navigation';
import '../styles/app.css';
import { installTouchTranscript } from './touch-transcript';

declare global {
  interface Window {
    mainframeTranscriptConfig?: unknown;
  }
}

function Transcript({ controller, port }: { controller: AcpChatController; port: number }) {
  const runtime = useChatThreadRuntime(controller, port, { active: true, ownsComposer: false });
  const { chatId } = controller.getState();
  const items = useDelegatedGateSessions(port, chatId);
  return (
    <ActiveDaemonProvider>
      <DaemonPortProvider port={port}>
        <AssistantRuntimeProvider runtime={runtime}>
          <ChatFileBases />
          <TooltipProvider>
            <TranscriptQuoteContext.Provider value={(text) => post({ type: 'quote', chatId, text })}>
              <NativeActions chatId={chatId}>
                <NativeSessionNavigation.Provider
                  value={(targetChatId, kind) => post({ type: 'open-session', chatId, targetChatId, kind })}
                >
                  <DelegatedGateSessions.Provider value={{ chatId, items }}>
                    <EmbedBotExchanges controller={controller}>
                      <TranscriptThread header={<EmbedFind chatId={chatId} />} />
                    </EmbedBotExchanges>
                    <EmbedFileDialog />
                  </DelegatedGateSessions.Provider>
                  <Toaster position="bottom-center" />
                </NativeSessionNavigation.Provider>
              </NativeActions>
            </TranscriptQuoteContext.Provider>
          </TooltipProvider>
        </AssistantRuntimeProvider>
      </DaemonPortProvider>
    </ActiveDaemonProvider>
  );
}

function boot() {
  installTouchTranscript();
  setRulesSource(askHostForRules);
  const injected = window.mainframeTranscriptConfig;
  delete window.mainframeTranscriptConfig;
  const container = document.getElementById('root')!;
  container.dataset.chatColumn = '';
  const root = createRoot(container);
  let port: number;
  const chats = embedChats(
    (chatId) => new AcpChatController(chatId, port, daemonWs),
    (controller) =>
      flushSync(() =>
        root.render(<Transcript key={controller.getState().chatId} controller={controller} port={port} />),
      ),
  );
  const parsed = embedConfig.safeParse(injected);
  if (injected !== undefined && !parsed.success) post({ type: 'error', code: 'invalid-config' });
  installBridge({
    find: applyFindCommand,
    rules: receiveRules,
    initialConfig: parsed.success ? parsed.data : undefined,
    openChat: chats.open,
    init: (config) => {
      const url = new URL(config.endpoint);
      port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
      restrictNavigation(url, (href) => post({ type: 'open-link', url: href }));
      document.documentElement.classList.toggle('dark', config.theme === 'dark');
      document.documentElement.style.fontSize = `${config.fontScale * 100}%`;
      setActiveDaemon({
        id: 'embed',
        kind: 'remote',
        label: config.label,
        baseUrl: url.origin,
        token: config.token,
      });
      daemonWs.setPort(port);
      daemonWs.connect();
      seedAdaptersFor(port);
      installPortTunnelSubscriber();
      seedPortTunnels(port);
      reseedOnReconnect(daemonWs, () => seedPortTunnels(port));
      return chats.open(config.chatId);
    },
  });
  post({ type: 'ready' });
}

boot();
