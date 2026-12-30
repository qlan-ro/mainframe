import { BotLookProvider, StepsBar } from '@/features/chat/messages/bot/bot-look';
import { useDirectBot } from '@/features/projects/bot-directory';
import { startReconciling } from '@/features/chat/outbox/reconcile';
import { DelegatedGateSessions } from '@/features/chat/gates/delegated-gate-sessions';
import { useDelegatedGateSessions } from './use-delegated-gate-sessions';
import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { BotTranscript } from './BotTranscript';
import { ChatFileBases } from './ChatFileBases';
import { NativeActions } from './NativeActions';
import { EmbedBotExchanges } from './EmbedBotExchanges';
import { EmbedAgents } from './EmbedAgents';
import { EmbedFiles } from './EmbedFiles';
import { EmbedPages, applyPageCommand } from './EmbedPages';
import { EmbedFind, applyFindCommand } from './EmbedFind';
import { NativeTakeBack } from '@/features/chat/messages/UnreadLine';
import { TranscriptQuoteContext } from '@/features/chat/messages/use-quote-message';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { AssistantRuntimeProvider } from '@assistant-ui/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { TranscriptThread } from '@/features/chat/thread/TranscriptThread';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { setRulesSource } from '@/features/projects/turn-context';
import { PageController } from '@/features/sessions/runtime/use-chat-controller';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { installPortTunnelSubscriber } from '@/store/port-tunnels';
import { seedPortTunnels } from '@/store/port-tunnels-seed';
import { reseedOnReconnect } from '../app/reseed-on-reconnect';
import { seedAdaptersFor } from '@/store/adapters-seed';
import { reconnectAcpClients } from '@/lib/daemon/acp-clients';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { z } from 'zod';
import { embedConfig, type embedBotChat, type embedBotDisplay } from '@qlan-ro/mainframe-client-core/embed/bridge';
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

const postTakeBack = (chatId: string, { messageId, content, attachmentIds }: QueuedMessageRef) =>
  post({ type: 'take-back', chatId, messageId, content, ...(attachmentIds?.length && { attachmentIds }) });

/** The app's word for a bot, until the page has read the project's bots itself. */
const botNames = new Map<string, string>();

function Transcript({ controller, port }: { controller: AcpChatController; port: number }) {
  const runtime = useChatThreadRuntime(controller, port, { active: true, ownsComposer: false });
  const { chatId } = controller.getState();
  const items = useDelegatedGateSessions(port, chatId);
  const bot = useDirectBot(chatId)?.name ?? botNames.get(chatId);
  return (
    <ActiveDaemonProvider>
      <DaemonPortProvider port={port}>
        <AssistantRuntimeProvider runtime={runtime}>
          <ChatFileBases />
          <TooltipProvider>
            <NativeTakeBack.Provider value={(ref) => postTakeBack(chatId, ref)}>
              <TranscriptQuoteContext.Provider value={(text) => post({ type: 'quote', chatId, text })}>
                <EmbedPages chatId={chatId}>
                  <NativeActions chatId={chatId}>
                    <NativeSessionNavigation.Provider
                      value={(targetChatId, kind) => post({ type: 'open-session', chatId, targetChatId, kind })}
                    >
                      <DelegatedGateSessions.Provider value={{ chatId, items }}>
                        <PageController value={controller}>
                          <EmbedAgents>
                            <EmbedBotExchanges controller={controller}>
                              <BotLookProvider chatId={chatId} name={bot}>
                                <TranscriptThread
                                  header={
                                    <>
                                      <EmbedFind chatId={chatId} />
                                      <StepsBar />
                                    </>
                                  }
                                />
                              </BotLookProvider>
                            </EmbedBotExchanges>
                          </EmbedAgents>
                        </PageController>
                        <EmbedFiles />
                      </DelegatedGateSessions.Provider>
                      <Toaster position="bottom-center" />
                    </NativeSessionNavigation.Provider>
                  </NativeActions>
                </EmbedPages>
              </TranscriptQuoteContext.Provider>
            </NativeTakeBack.Provider>
          </TooltipProvider>
        </AssistantRuntimeProvider>
      </DaemonPortProvider>
    </ActiveDaemonProvider>
  );
}

function applyDisplay({ theme, fontScale }: Pick<z.output<typeof embedConfig>, 'theme' | 'fontScale'>) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.fontSize = `${fontScale * 100}%`;
}

const openLink = (url: string) => post({ type: 'open-link', url });

function botPage(root: Root) {
  let restricted = false;
  return (chat: z.output<typeof embedBotChat>, display: z.output<typeof embedBotDisplay>) => {
    if (!restricted) restrictNavigation(null, openLink);
    restricted = true;
    applyDisplay(display);
    flushSync(() => root.render(<BotTranscript chat={chat} />));
  };
}

function connectWorker(port: number) {
  daemonWs.setPort(port);
  daemonWs.connect();
  seedAdaptersFor(port);
  installPortTunnelSubscriber();
  seedPortTunnels(port);
  reseedOnReconnect(daemonWs, () => {
    reconnectAcpClients();
    seedPortTunnels(port);
  });
}

function reconcileWhileShown(port: number) {
  const stop = startReconciling(port);
  window.addEventListener(
    'pagehide',
    () => {
      stop();
      window.addEventListener('pageshow', () => reconcileWhileShown(port), { once: true });
    },
    { once: true },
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
    page: applyPageCommand,
    rules: receiveRules,
    initialConfig: parsed.success ? parsed.data : undefined,
    openChat: (chatId, bot) => {
      if (bot) botNames.set(chatId, bot);
      return chats.open(chatId);
    },
    showBot: botPage(root),
    init: (config, bot) => {
      if (bot) botNames.set(config.chatId, bot);
      const url = new URL(config.endpoint);
      port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
      restrictNavigation(url, openLink);
      applyDisplay(config);
      setActiveDaemon({
        id: 'embed',
        kind: 'remote',
        label: config.label,
        baseUrl: url.origin,
        token: config.token,
      });
      reconcileWhileShown(port);
      connectWorker(port);
      return chats.open(config.chatId);
    },
  });
  post({ type: 'ready' });
}

boot();
