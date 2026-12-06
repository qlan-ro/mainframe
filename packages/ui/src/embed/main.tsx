import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AssistantRuntimeProvider } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { embedConfig } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { installBridge, post } from './native-bridge';
import { restrictNavigation } from './navigation';
import '../styles/app.css';
import './touch-gates.css';

declare global {
  interface Window {
    mainframeTranscriptConfig?: unknown;
  }
}

function Transcript({ controller, port }: { controller: AcpChatController; port: number }) {
  const runtime = useChatThreadRuntime(controller, port, { active: true, ownsComposer: false });
  return (
    <DaemonPortProvider port={port}>
      <AssistantRuntimeProvider runtime={runtime}>
        <TooltipProvider>
          <ChatThread nativeComposer />
        </TooltipProvider>
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
}

function revealFocusedGateField() {
  const field = document.activeElement;
  if (
    field instanceof HTMLElement &&
    field.matches('[data-chat-gate] :is([data-slot=questionnaire-input], textarea)')
  ) {
    requestAnimationFrame(() => field.scrollIntoView({ block: 'center', inline: 'nearest' }));
  }
}

function boot() {
  document.documentElement.dataset.transcriptDensity = 'touch';
  window.visualViewport?.addEventListener('resize', revealFocusedGateField);
  const injected = window.mainframeTranscriptConfig;
  delete window.mainframeTranscriptConfig;
  const root = createRoot(document.getElementById('root')!);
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
      return openChat(config.chatId);
    },
  });
  post({ type: 'ready' });
}

boot();
