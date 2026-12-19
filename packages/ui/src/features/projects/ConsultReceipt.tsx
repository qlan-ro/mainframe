import { useMemo } from 'react';
import type { HomeConsult } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MessageCircle, Square } from 'lucide-react';
import { mfToast } from '@/lib/toast';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { useChatController } from '../sessions/runtime/use-chat-controller';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useKeepAttached } from '../workspace-chat/use-conversation-thread';
import { useControllerState } from '../chat/runtime/use-chat-thread-runtime';
import { useNativeThreadMessages } from '../chat/runtime/use-native-thread-messages';
import { isRunningFromState } from '../chat/runtime/chat-extras';
import { useSwitchToWorker } from './bot-directory';
import type { ConsultLink } from './placement/consult-links';
import { useRemoteAnswer } from './placement/remote-answer';
import { openOn } from './placement/remote-consult';
import { SharedReply, sharedKey, type SharedTarget } from './use-shared-consults';
import { openSharedSession } from '../shared-bots/api';
import { workerLabel } from './placement/worker-client';

/** A consult of this Home; `link` when it ran on another worker. */
export type ConsultRow = HomeConsult & { link?: ConsultLink; shared?: SharedTarget; handoff?: string };

export const consultKey = ({ chatId, link, shared, botId }: ConsultRow) =>
  shared ? sharedKey(botId, chatId) : link ? JSON.stringify([link.workerId, chatId]) : chatId;
const creditOf = ({ name, link }: ConsultRow) => (link ? `${name} on ${workerLabel(link.workerId)}` : name);

function useConsultResult(chatId: string, controller: ReturnType<typeof useChatController>) {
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

interface ReceiptProps {
  consult: ConsultRow;
  history: ConsultRow[];
  select: (key: string) => void;
}

function ConsultHistory({ history, select, consult }: ReceiptProps) {
  if (history.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button data-testid="consult-history" variant="ghost" size="xs">
          {history.length} {consult.handoff ? 'handoffs' : 'consults'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {history.map((row) => (
          <DropdownMenuItem
            key={consultKey(row)}
            data-testid={`consult-history-${row.chatId}`}
            aria-current={consultKey(row) === consultKey(consult)}
            onSelect={() => select(consultKey(row))}
          >
            <span className="truncate">
              {row.handoff && row.handoff + ' · '}
              {creditOf(row)} · {row.question}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LocalResult({ chatId }: { chatId: string }) {
  const controller = useChatController(chatId, useDaemonPort());
  useKeepAttached(controller);
  const running = isRunningFromState(useControllerState(controller));
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <Result text={useConsultResult(chatId, controller)} />
      </div>
      {running && (
        <Button
          variant="ghost"
          size="xs"
          data-testid={`consult-stop-${chatId}`}
          onClick={() => void controller.cancel()}
        >
          <Square data-icon="inline-start" className="fill-current text-crit" />
          Stop
        </Button>
      )}
    </div>
  );
}

const files = (n: number) => (n === 0 ? 'no uncommitted files' : `${n} uncommitted file${n === 1 ? '' : 's'}`);

/** The checkout a build was sent against, exactly as read on its worker. */
function BuildRevision({ link: { build, workerId } }: { link: ConsultLink }) {
  if (!build) return null;
  return (
    <p data-testid="consult-build-revision" className="text-meta text-muted-foreground">
      Sent to build {workerLabel(workerId)} at <code className="font-mono">{build.commit.slice(0, 12)}</code>
      {build.branch && ` on ${build.branch}`}, {files(build.uncommitted)}
      {build.instead && `, chosen instead of ${build.instead.slice(0, 12)}`}
    </p>
  );
}

function RemoteResult({ link }: { link: ConsultLink }) {
  return (
    <>
      <BuildRevision link={link} />
      <Result text={useRemoteAnswer(link)} />
    </>
  );
}

function Result({ text }: { text: string }) {
  return <p className="line-clamp-3 text-body whitespace-pre-wrap wrap-anywhere">{text}</p>;
}

function useOpenConsult() {
  const switchToWorker = useSwitchToWorker();
  return ({ chatId, link, shared, botId }: ConsultRow) => {
    if (shared) return openSharedSession(shared.localId, botId, chatId);
    if (!link) return void openSessionById(chatId);
    openOn(link.workerId, link.projectId, chatId, switchToWorker).catch((error: unknown) =>
      mfToast.error('Couldn’t open consult', { description: error instanceof Error ? error.message : undefined }),
    );
  };
}

export function ConsultReceipt(props: ReceiptProps) {
  const { consult } = props;
  const open = useOpenConsult();
  return (
    <section aria-label={`Reply from ${creditOf(consult)}`} className="min-w-0 border-b border-border px-4 py-2">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="link"
          data-testid="project-consult"
          className="h-auto min-w-0 shrink justify-start p-0 text-body"
          onClick={() => open(consult)}
        >
          <MessageCircle />
          <span className="truncate">
            {consult.handoff && consult.handoff + ' · '}
            {creditOf(consult)} · {consult.question}
          </span>
        </Button>
        <ConsultHistory {...props} />
      </div>
      {consult.shared ? (
        <SharedReply target={consult.shared} id={consult.chatId} />
      ) : consult.link ? (
        <RemoteResult link={consult.link} />
      ) : (
        <LocalResult chatId={consult.chatId} />
      )}
    </section>
  );
}
