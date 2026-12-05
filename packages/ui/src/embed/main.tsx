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
          <ChatThread />
        </TooltipProvider>
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
}

function boot() {
  const parsed = embedConfig.safeParse(window.mainframeTranscriptConfig);
  delete window.mainframeTranscriptConfig;
  const root = createRoot(document.getElementById('root')!);
  if (!parsed.success) {
    post({ type: 'error', code: 'invalid-config' });
    root.render(
      <p role="alert" className="p-4 text-sm">
        The transcript could not be opened.
      </p>,
    );
    return;
  }
  const { endpoint, token, chatId, theme, fontScale } = parsed.data;
  const url = new URL(endpoint);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  restrictNavigation(url, (href) => post({ type: 'open-link', url: href }));
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.fontSize = `${fontScale * 100}%`;
  setActiveDaemon({ id: 'embed', kind: 'remote', label: 'Paired daemon', baseUrl: url.origin, token });
  daemonWs.setPort(port);
  daemonWs.connect();
  const controller = new AcpChatController(chatId, port, daemonWs);
  installBridge(controller);
  root.render(<Transcript controller={controller} port={port} />);
}

boot();
