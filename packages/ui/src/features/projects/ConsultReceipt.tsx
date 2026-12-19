import { useMemo } from 'react';
import { MessageCircle } from 'lucide-react';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { useChatController } from '../sessions/runtime/use-chat-controller';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useKeepAttached } from '../workspace-chat/use-conversation-thread';
import { useControllerState } from '../chat/runtime/use-chat-thread-runtime';
import { useNativeThreadMessages } from '../chat/runtime/use-native-thread-messages';
import { isRunningFromState } from '../chat/runtime/chat-extras';

export interface Consult {
  name: string;
  question: string;
  chatId: string;
}

function useConsultResult(chatId: string) {
  const controller = useChatController(chatId, useDaemonPort());
  useKeepAttached(controller);
  const state = useControllerState(controller);
  const messages = useNativeThreadMessages(state);
  const running = isRunningFromState(state);
  const model = useMemo(
    () => buildTurns(messages, { rootThreadId: chatId, ancestors: [], pendingToolIds: new Set(), isRunning: running }),
    [messages, running, chatId],
  );
  if (Object.keys(state.interactions.permissions).length) return 'Needs your attention';
  if (state.loadState.type === 'error') return 'Couldn’t load the answer';
  const first = model.turns.values().next().value;
  if (first?.ended === 'stopped') return 'Stopped';
  if (first?.ended === 'error') return 'Failed';
  const answer = [...model.slices.values()]
    .filter((slice) => slice.turnKey === first?.key)
    .flatMap((slice) => slice.answer.flatMap(({ part }) => (part.type === 'text' ? [part.text] : [])))
    .join('\n\n');
  return answer || (running ? 'Working…' : state.loadState.type === 'ready' ? 'Open session' : 'Loading…');
}

export function ConsultReceipt({ consult }: { consult: Consult }) {
  const result = useConsultResult(consult.chatId);
  return (
    <section aria-label={`Reply from ${consult.name}`} className="min-w-0 border-b border-border px-4 py-2">
      <Button
        variant="link"
        data-testid="project-consult"
        className="h-auto max-w-full justify-start p-0 text-body"
        onClick={() => openSessionById(consult.chatId)}
      >
        <MessageCircle />
        <span className="truncate">
          {consult.name} · {consult.question}
        </span>
      </Button>
      <p className="line-clamp-3 text-body whitespace-pre-wrap wrap-anywhere">{result}</p>
    </section>
  );
}
