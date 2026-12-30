/** One message of a bot in its chat: the answers, what the person must see, and the sessions it started. */
import { memo, useMemo, type ReactNode } from 'react';
import { MessagePrimitive } from '@assistant-ui/react';
import { Check, X } from 'lucide-react';
import type { MessageSlice, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useLongPress } from '@/lib/ui/use-long-press';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { useMessageId } from '../../view-model/message-data';
import { MentionedFiles } from '../../mentioned-files/MentionedFiles';
import { EventMarker } from '../../tools/markers/EventMarker';
import { BotExchangesAfter } from '../BotExchanges';
import { CoordinatorForkMarkers } from '../CoordinatorForks';
import { MessagePathContextMenu } from '../MessagePathContextMenu';
import { SavedDrafts } from '../turn/SavedDrafts';
import { openerOf } from '../turn/slice-late-results';
import { StepEntry } from '../turn/StepList';
import { TextUnit } from '../turn/TextUnit';
import { TranscriptScopeProvider, useTranscriptScope } from '../turn/transcript-scope';
import { useTurnActions, useTurnSelector } from '../turn/turn-context';
import { useAnsweredRequests, type AnsweredRequest } from './answered-requests';
import { BotFooter, TurnEnd, useHeldAnswer } from './BotFooter';
import { botTurns, readsAsAnswer, standsOut, unitsOf, workingTurn } from './bot-turns';
import { SessionCard } from './SessionCard';

const NONE: readonly AnsweredRequest[] = [];

function Answer({ unit, turnKey }: { unit: TurnUnit; turnKey: string }) {
  const hold = useLongPress(() =>
    useHeldAnswer.setState((held) => ({ turnKey: held.turnKey === turnKey ? undefined : turnKey })),
  );
  return (
    <div {...hold} data-testid="bot-answer" className="-ml-(--mf-tr-outset) flex min-w-0 not-first:mt-1.5">
      <div className="mf-bot-bubble max-w-[80%] min-w-0 rounded-[16px] px-4 py-2 wrap-anywhere">
        <TextUnit unit={unit} />
      </div>
    </div>
  );
}

function Answered({ request }: { request: AnsweredRequest }) {
  const Icon = request.allowed ? Check : X;
  return (
    <p
      data-testid="bot-request-answered"
      className="flex min-w-0 items-center gap-2 py-0.5 text-body text-muted-foreground"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0">{request.words}</span>
      <FadeLabel className="font-mono text-meta">{request.subject}</FadeLabel>
    </p>
  );
}

/** The sessions a finished turn started stand under its answer. */
function useSessions(slice: MessageSlice, running: boolean): readonly TurnUnit[] {
  const { model } = useTurnActions();
  const keys = useTurnSelector(
    (state) =>
      slice.footer && !running
        ? botTurns(state.model)
            .get(slice.turnKey)
            ?.sessions.map(({ key, part }) => `${key} ${part.type === 'tool-call' && part.result !== undefined}`)
            .join('\n')
        : undefined,
    undefined,
  );
  return useMemo(
    () => (keys ? botTurns(model()).get(slice.turnKey)?.sessions : undefined) ?? [],
    [keys, model, slice.turnKey],
  );
}

interface Shown {
  running: boolean;
  answers: ReadonlySet<TurnUnit>;
  /** The words that came with a request. */
  asking: ReadonlySet<string>;
  turnKey: string;
}

function entryOf(unit: TurnUnit, { running, answers, asking, turnKey }: Shown): ReactNode {
  const { part, key } = unit;
  if (part.type === 'text') {
    const shown = running ? readsAsAnswer(unit) && answers.has(unit) : answers.has(unit);
    return (shown || asking.has(key)) && <Answer key={key} unit={unit} turnKey={turnKey} />;
  }
  const kind = standsOut(unit);
  if (kind === 'picture') return <TextUnit key={key} unit={unit} />;
  if (part.type !== 'tool-call') return null;
  if (kind === 'event') return <EventMarker key={key} unit={unit} part={part} />;
  if (kind === 'session') return running && <SessionCard key={key} unit={unit} part={part} />;
  if (kind === 'result') return <StepEntry key={key} step={{ type: 'single', key, unit }} turnKey={turnKey} />;
  return null;
}

function BotSliceBody({ slice }: { slice: MessageSlice }) {
  const { turnKey } = slice;
  const runAfter = useChatExtrasSelector((extras) => extras?.state.run?.after);
  const running = useTurnSelector(({ model }) => workingTurn(model, runAfter) === turnKey, false);
  const waitingText = useTurnSelector(
    ({ model }) => (model.turns.get(turnKey)?.needsYou ? botTurns(model).get(turnKey)?.lastText?.key : undefined),
    undefined,
  );
  const answered = useAnsweredRequests((s) => s.byMessage[slice.messageId]) ?? NONE;
  const sessions = useSessions(slice, running);
  const texts = useAnsweredRequests((s) => s.texts);
  const asking = useMemo(() => new Set(texts).add(waitingText ?? ''), [texts, waitingText]);
  const shown: Shown = {
    running,
    turnKey,
    answers: new Set(slice.answer),
    asking,
  };
  const entries = unitsOf(slice)
    .map((unit) => entryOf(unit, shown))
    .filter(Boolean);
  const opener = openerOf(slice);
  const empty = !entries.length && !opener && !answered.length && !slice.footer;
  return (
    <MessagePrimitive.Root
      data-testid="chat-assistant-message"
      data-message-id={slice.messageId}
      data-tr-message
      className={cn('relative flex min-w-0 flex-col gap-1.5', !empty && 'pb-1.5')}
    >
      {opener}
      {entries.length > 0 && <MessagePathContextMenu>{entries}</MessagePathContextMenu>}
      {answered.map((request) => (
        <Answered key={request.id} request={request} />
      ))}
      {sessions.map(
        (unit) => unit.part.type === 'tool-call' && <SessionCard key={unit.key} unit={unit} part={unit.part} />,
      )}
      {slice.footer && !running && (
        <>
          <MentionedFiles units={slice.answer} />
          <SavedDrafts turnKey={turnKey} />
          <TurnEnd turnKey={turnKey} />
          <CoordinatorForkMarkers />
          <BotFooter turnKey={turnKey} />
        </>
      )}
      {slice.footer && <BotExchangesAfter />}
    </MessagePrimitive.Root>
  );
}

export const BotSlice = memo(function BotSlice({ slice }: { slice: MessageSlice }) {
  const parent = useTranscriptScope();
  const messageId = useMessageId();
  const live = useTurnSelector(({ model }) => model.turns.get(slice.turnKey)?.live ?? false, true);
  const scope = useMemo(() => ({ ...parent, messageId, live }), [parent, messageId, live]);
  return (
    <TranscriptScopeProvider value={scope}>
      <BotSliceBody slice={slice} />
    </TranscriptScopeProvider>
  );
});
