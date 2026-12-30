import { workerInSentence } from '@/lib/daemon/local-target';
import { useContext } from 'react';
import type { HomeConsult } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MessageCircle, Square } from 'lucide-react';
import { mfToast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { FadeLabel } from '@/components/ui/fade-label';
import { NativeSessionNavigation } from '../../chat/thread/native-session-navigation';
import { useOpenSession } from '../../sessions/open-session';
import type { ConsultLink } from '../placement/consult-links';
import { useRemoteAnswer } from '../placement/remote-answer';
import { receiptLine } from './consult-result';
import { useLocalResult } from './use-local-result';
import { sharedKey, type SharedTarget } from './use-shared-consults';
import { openSharedSession } from '../../shared-bots/api';
import { workerLabel } from '../placement/worker-client';

/** A consult of a session; `link` when it ran on another worker. */
export type ConsultRow = HomeConsult & { link?: ConsultLink; shared?: SharedTarget; handoff?: string };

export const consultKey = ({ chatId, link, shared, botId }: ConsultRow) =>
  shared ? sharedKey(botId, chatId) : link ? JSON.stringify([link.workerId, chatId]) : chatId;
export const creditOf = ({ name, link }: ConsultRow) =>
  link ? `${name} on ${workerInSentence(workerLabel(link.workerId))}` : name;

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
          {history.length} requests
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
            <FadeLabel>
              {row.handoff && row.handoff + ' · '}
              {creditOf(row)} · {row.question}
            </FadeLabel>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LocalResult({ chatId }: { chatId: string }) {
  const { result, running, stop } = useLocalResult(chatId);
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <Result text={receiptLine(result)} />
      </div>
      {running && (
        <Button variant="ghost" size="xs" data-testid={`consult-stop-${chatId}`} onClick={stop}>
          <Square data-icon="inline-start" className="fill-current text-crit" />
          Stop
        </Button>
      )}
    </div>
  );
}

const files = (n: number) => (n === 0 ? 'no uncommitted files' : `${n} uncommitted file${n === 1 ? '' : 's'}`);

/** The checkout a build was sent against, exactly as read on its worker. */
export function BuildRevision({ link: { build, workerId } }: { link: ConsultLink }) {
  if (!build) return null;
  return (
    <p data-testid="consult-build-revision" className="text-meta text-muted-foreground">
      Sent to build {workerInSentence(workerLabel(workerId))} at{' '}
      <code className="font-mono">{build.commit.slice(0, 12)}</code>
      {build.branch && ` on ${build.branch}`}, {files(build.uncommitted)}
      {build.instead && `, chosen instead of ${build.instead.slice(0, 12)}`}
    </p>
  );
}

function RemoteResult({ link }: { link: ConsultLink }) {
  return (
    <>
      <BuildRevision link={link} />
      <Result text={receiptLine(useRemoteAnswer(link))} />
    </>
  );
}

function Result({ text }: { text: string }) {
  return <p className="line-clamp-3 text-body whitespace-pre-wrap wrap-anywhere">{text}</p>;
}

/** On the phone the app opens the bot's session over this one. */
export function useOpenConsult() {
  const native = useContext(NativeSessionNavigation);
  const openSession = useOpenSession();
  return ({ chatId, link, shared, botId }: ConsultRow) => {
    if (shared) return openSharedSession(shared.localId, botId, chatId);
    if (!link) return native ? native(chatId, 'consult') : void openSessionById(chatId);
    openSession({ workerId: link.workerId, projectId: link.projectId, chatId }).catch((error: unknown) =>
      mfToast.error('Couldn’t open the bot’s chat', {
        description: error instanceof Error ? error.message : undefined,
      }),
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
          variant="ghost"
          size="xs"
          data-testid="project-consult"
          className="-ml-2 min-w-0 shrink justify-start text-body"
          onClick={() => open(consult)}
        >
          <MessageCircle />
          <FadeLabel>
            {consult.handoff && consult.handoff + ' · '}
            {creditOf(consult)} · {consult.question}
          </FadeLabel>
        </Button>
        <ConsultHistory {...props} />
      </div>
      {consult.link ? <RemoteResult link={consult.link} /> : <LocalResult chatId={consult.chatId} />}
    </section>
  );
}
