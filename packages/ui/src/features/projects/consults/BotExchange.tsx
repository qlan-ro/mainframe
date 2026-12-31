import { workerInSentence } from '@/lib/daemon/local-target';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { ArrowUpRight, Paperclip, Square } from 'lucide-react';
import { BotFace } from '@/components/ui/bot-face';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';
import { FromAnotherWorker } from '../../chat/links/another-worker';
import { Prose } from '../../chat/messages/turn/Prose';
import { UserBubble } from '../../chat/messages/UserBubble';
import { UserText } from '../../chat/messages/UserMessage';
import { useControllerState } from '../../chat/runtime/use-chat-thread-runtime';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { useChatController } from '../../sessions/runtime/use-chat-controller';
import type { ConsultLink } from '../placement/consult-links';
import { useBotFace } from '../known-faces';
import { useRemoteAnswer } from '../placement/remote-answer';
import { workerLabel } from '../placement/worker-client';
import { BuildRevision, creditOf, useOpenConsult, type ConsultRow } from './ConsultReceipt';
import type { ConsultResult } from './consult-result';
import { useLocalResult } from './use-local-result';
import { useSharedResult, type SharedTarget } from './use-shared-consults';

const TONES = { fail: 'text-fail', warning: 'text-warning' } as const;

/** True once the element came near the viewport: an answer nobody scrolled to is not fetched. */
function useSeen() {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: '400px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
}

function Question({ name, text, children }: { name: string; text: string; children?: ReactNode }) {
  const at = <span className="font-medium">@{name}</span>;
  const shown = visibleMessageText(text);
  return (
    <div className="-mr-(--mf-tr-outset) flex min-w-0 flex-col items-end gap-1">
      <UserBubble>
        {/^> /m.test(shown) ? (
          <UserText text={shown} lead={at} />
        ) : (
          <>
            {at} <span className="whitespace-pre-wrap">{shown}</span>
          </>
        )}
      </UserBubble>
      {children}
    </div>
  );
}

/** The files that went along, as the bot's own session has them. */
function SentFiles({ chatId }: { chatId: string }) {
  const { messages } = useControllerState(useChatController(chatId, useDaemonPort()));
  const files = messages.find(({ role }) => role === 'user')?.attachments ?? [];
  return files.map(({ id, name }) => (
    <p key={id} className="flex max-w-[85%] items-center gap-1 text-meta text-muted-foreground">
      <Paperclip className="size-3 shrink-0" aria-hidden />
      <FadeLabel>{name}</FadeLabel>
    </p>
  ));
}

function Credit({ consult, onOpen }: { consult: ConsultRow; onOpen: () => void }) {
  const { botId, name, link, shared } = consult;
  const face = useBotFace(botId);
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-body">
      <BotFace face={face} size={20} />
      <FadeLabel className="font-medium">{name}</FadeLabel>
      {shared && <span className="shrink-0 text-meta text-muted-foreground">Shared</span>}
      {link && (
        <FadeLabel className="text-meta text-muted-foreground">
          on {workerInSentence(workerLabel(link.workerId))}
        </FadeLabel>
      )}
      <Button
        variant="ghost"
        size="xs"
        data-testid="project-consult"
        aria-label={`Open ${name}’s session`}
        className="shrink-0 text-muted-foreground"
        onClick={onOpen}
      >
        Open session
        <ArrowUpRight />
      </Button>
    </div>
  );
}

function Answer({ result, stop, stopId }: { result: ConsultResult; stop?: () => void; stopId?: string }) {
  const { answer, status, tone } = result;
  return (
    <>
      {answer && <Prose text={answer} className="mt-1.5 mf-prose mf-tr-answer" />}
      {(status || stop) && (
        <div className="mt-1 flex min-h-7 items-center gap-2 text-meta">
          <span role="status" className={cn('min-w-0', tone ? TONES[tone] : 'text-muted-foreground')}>
            {status}
          </span>
          {stop && (
            <Button variant="ghost" size="xs" data-testid={`consult-stop-${stopId}`} onClick={stop}>
              <Square data-icon="inline-start" className="fill-current text-crit" />
              Stop
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function LocalAnswer({ chatId }: { chatId: string }) {
  const { result, running, stop } = useLocalResult(chatId);
  return <Answer result={result} stop={running ? stop : undefined} stopId={chatId} />;
}

function RemoteAnswer({ link }: { link: ConsultLink }) {
  const result = useRemoteAnswer(link);
  return (
    <>
      <BuildRevision link={link} />
      <Answer result={result} />
    </>
  );
}

function SharedSource({
  target,
  id,
  report,
}: {
  target: SharedTarget;
  id: string;
  report: (r: ConsultResult) => void;
}) {
  const result = useSharedResult(target, id);
  const { question, answer, status, tone, settled } = result;
  useEffect(
    () => report({ question, answer, status, tone, settled }),
    [report, question, answer, status, tone, settled],
  );
  return null;
}

/** The shared session is polled only until its answer settles. */
function useSharedAnswer(consult: ConsultRow, seen: boolean) {
  const [result, setResult] = useState<ConsultResult>({ answer: '', status: 'Loading…', settled: false });
  const { shared, chatId } = consult;
  const source = shared && seen && !result.settled && <SharedSource target={shared} id={chatId} report={setResult} />;
  return { result, source };
}

/** One question the person asked a bot from this session, and the bot's answer, as two messages of the transcript. */
export function BotExchange({ consult }: { consult: ConsultRow }) {
  const { ref, seen } = useSeen();
  const open = useOpenConsult();
  const shared = useSharedAnswer(consult, seen);
  const { name, link, chatId } = consult;
  return (
    <section
      ref={ref}
      aria-label={`Reply from ${creditOf(consult)}`}
      data-testid={`bot-exchange-${chatId}`}
      className="flex min-w-0 flex-col gap-3"
    >
      <Question name={name} text={consult.question || shared.result.question || ''}>
        {seen && !consult.shared && !link && <SentFiles chatId={chatId} />}
      </Question>
      <div className="min-w-0">
        <Credit consult={consult} onOpen={() => open(consult)} />
        {shared.source}
        <FromAnotherWorker value={Boolean(consult.shared || link)}>
          {consult.shared ? (
            <Answer result={shared.result} />
          ) : link ? (
            seen && <RemoteAnswer link={link} />
          ) : (
            seen && <LocalAnswer chatId={chatId} />
          )}
        </FromAnotherWorker>
      </div>
    </section>
  );
}
