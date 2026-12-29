import { type KeyboardEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import { Button } from '@/components/ui/button';
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
} from '@/components/ui/questionnaire';
import { hasKeyboard } from '@/lib/conversation-focus';
import { cn } from '@/lib/utils';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import {
  GateCardShell,
  GATE_BODY_INSET,
  GATE_BUTTON,
  GATE_COUNTER,
  GATE_OUTLINE,
  GATE_PRIMARY,
} from './shared/GateShell';
import { buildAskUserQuestionResponse } from './build-control-response';
import { QuestionClock } from './QuestionClock';
import { AskQuestionStep } from './AskQuestionStep';
import { assembleAnswers, hasEntries, questionField, readEntries, readPicks, type AskQuestion } from './answers';
import { questionDrafts } from './gate-drafts';
import { askerParts, type GateContext, type ReplyFn } from './gate-types';
import { visibleLine } from './visible-text';
import { useGateArmed } from './GateGuard';
import { focusComposerOf } from '../composer/focus-composer';
import { useHasDraft } from '../composer/segments/use-submit-composition';

export interface AskUserQuestionGateProps {
  entry: ChatPermissionEntry;
  reply: ReplyFn;
  chatId?: string;
  context?: GateContext;
}

const EMPTY_QUESTIONS: AskQuestion[] = [];
const OUTLINE = cn(GATE_BUTTON, GATE_OUTLINE);
const PRIMARY = cn(GATE_BUTTON, GATE_PRIMARY);

function useStatuses() {
  const [statuses, setStatuses] = useState<Record<number, QuestionnaireItemStatus>>({});
  const onStatusChange = useCallback((index: number, status: QuestionnaireItemStatus) => {
    setStatuses((prev) => (prev[index] === status ? prev : { ...prev, [index]: status }));
  }, []);
  return { statuses, onStatusChange };
}

/** The question on screen and what the form holds, kept when the card goes away unanswered. */
function useKeptEntries({ entry, chatId }: AskUserQuestionGateProps, count: number) {
  const { request } = entry;
  const [draft] = useState(() => questionDrafts.read(chatId, request));
  const [item, setItem] = useState(draft?.item ?? questionField(0));
  const form = useRef<HTMLFormElement>(null);
  const latest = useRef({ chatId, request, count, item });
  useLayoutEffect(() => {
    latest.current = { chatId, request, count, item };
  });
  useLayoutEffect(() => {
    const element = form.current;
    return () => {
      const { chatId, request, count, item } = latest.current;
      if (element) questionDrafts.keep(chatId, request, { item, picks: readEntries(element, count) });
    };
  }, []);
  return { draft, item, setItem, form };
}

/** "1 of 2" in the card's corner: the kit's progressbar, drawn as the gate counter badge (G4). */
function GateProgress() {
  return (
    <QuestionnaireProgress
      className={cn('absolute top-3 right-4', GATE_COUNTER)}
      render={(props, state) => (
        <span {...props}>
          {state.current} of {state.total}
        </span>
      )}
    />
  );
}

function GateActions({
  answered,
  last,
  several,
  waiting,
  onSkipAll,
}: {
  answered: number;
  last: boolean;
  several: boolean;
  waiting: boolean;
  onSkipAll: () => void;
}) {
  const render = <Button disabledReason={waiting ? 'Answer this question first' : undefined} />;
  return (
    <QuestionnaireActions className={cn('pr-4 pb-3', GATE_BODY_INSET)}>
      <QuestionnairePrevious className={OUTLINE} data-testid="chat-question-back">
        Back
      </QuestionnairePrevious>
      {several && (
        <QuestionnaireSkip className={OUTLINE} data-testid="chat-question-skip-one">
          Skip question
        </QuestionnaireSkip>
      )}
      {(!several || !last) && (
        <Button variant="outline" className={OUTLINE} data-testid="chat-question-skip" onClick={onSkipAll}>
          {!several ? 'Skip' : answered ? 'Skip the rest' : 'Skip all'}
        </Button>
      )}
      <div data-gate-action-spacer className="flex-1" />
      <QuestionnaireNext className={PRIMARY} data-testid="chat-question-next" render={render}>
        Next
      </QuestionnaireNext>
      <QuestionnaireSubmit className={PRIMARY} data-testid="chat-question-submit" render={render}>
        {answered ? `Send ${answered} answer${answered === 1 ? '' : 's'}` : 'Send answers'}
      </QuestionnaireSubmit>
    </QuestionnaireActions>
  );
}

const isTextEntry = (target: EventTarget): boolean => target instanceof HTMLInputElement && target.type === 'text';

const IDLE = 'body,[data-mf-composer-input]';

/**
 * With an empty message box the keys go to the card, once it takes input: a number picks, Enter goes on. Focus
 * anywhere else, a terminal, another field or another chat, stays there. A letter goes back to the message box.
 */
function useKeysToCard(card: RefObject<HTMLDivElement | null>, writing: boolean) {
  const armed = useGateArmed();
  const taken = useRef(false);
  useEffect(() => {
    if (!armed || taken.current) return;
    taken.current = true;
    if (writing || !card.current || !document.activeElement?.matches(IDLE) || !hasKeyboard(card.current)) return;
    card.current.querySelector<HTMLElement>('input:is([type=radio],[type=checkbox])')?.focus();
  }, [armed, writing, card]);
}

function letterToComposer({ key, target, currentTarget, metaKey, ctrlKey, altKey }: KeyboardEvent<HTMLDivElement>) {
  if (metaKey || ctrlKey || altKey || isTextEntry(target) || !/^\p{L}$/u.test(key)) return;
  focusComposerOf(currentTarget);
}

function guardNumber(event: KeyboardEvent<HTMLDivElement>) {
  if (!/^[0-9]$/.test(event.key) || isTextEntry(event.target)) return;
  const footer = event.currentTarget.closest('[data-chat-footer]');
  const fields = footer?.querySelectorAll<HTMLElement>(
    '[data-mf-composer-input],[data-testid="composer-segment-input"]',
  );
  const writing = Array.from(fields ?? []).some((el) =>
    el instanceof HTMLTextAreaElement ? el.value : el.textContent,
  );
  if (writing || event.repeat || event.nativeEvent.isComposing) event.stopPropagation();
}

export function AskUserQuestionGate(props: AskUserQuestionGateProps) {
  const { entry, reply, context, chatId } = props;
  const questions = (entry.request.input.questions as AskQuestion[] | undefined) ?? EMPTY_QUESTIONS;
  const { draft, item, setItem, form } = useKeptEntries(props, questions.length);
  const { statuses, onStatusChange } = useStatuses();
  const waiting = (statuses[Number(item.slice(1))] ?? 'unanswered') === 'unanswered';
  const several = questions.length > 1;
  const [answering, setAnswering] = useState(() => hasEntries(draft?.picks));
  const writing = useHasDraft();
  const card = useRef<HTMLDivElement>(null);
  useKeysToCard(card, writing);
  const asker = visibleLine(askerParts(context, true).join(' · '));

  const sendAnswers = (element: HTMLFormElement) => {
    const picks = readPicks(element, questions.length);
    const { answers, structured } = assembleAnswers(questions, picks);
    // Every question skipped one by one is the whole request skipped.
    const none = Object.keys(answers).length === 0;
    void reply(buildAskUserQuestionResponse(entry, none ? undefined : answers, structured));
  };

  return (
    <div
      ref={card}
      onKeyDownCapture={guardNumber}
      onKeyDown={letterToComposer}
      className={cn(
        '[&:not(:focus-within)_[data-slot=questionnaire-choice-shortcut]]:hidden!',
        writing && '[&_[data-slot=questionnaire-choice-shortcut]]:hidden!',
      )}
      data-testid="chat-question-gate"
      role="group"
      aria-label="Question from the agent"
    >
      <GateCardShell className="relative">
        <Questionnaire
          ref={form}
          item={item}
          onItemChange={setItem}
          shortcuts="numbers"
          onChange={() => setAnswering(true)}
          onSubmit={(event) => {
            event.preventDefault();
            sendAnswers(event.currentTarget);
          }}
        >
          {several && <GateProgress />}
          {questions.map((question, index) => (
            <AskQuestionStep
              key={index}
              question={question}
              index={index}
              asker={asker}
              counted={several}
              entered={draft?.picks[index]}
              onStatusChange={onStatusChange}
            />
          ))}
          {chatId && context?.goesOnAt !== undefined && (
            <QuestionClock
              chatId={chatId}
              requestId={entry.request.requestId}
              goesOnAt={context.goesOnAt}
              questions={questions}
              answering={answering}
            />
          )}
          <GateActions
            several={several}
            waiting={waiting}
            last={item === questionField(questions.length - 1)}
            answered={Object.values(statuses).filter((s) => s === 'answered').length}
            onSkipAll={() => {
              if (!several) void reply(buildAskUserQuestionResponse(entry, undefined));
              else if (form.current) sendAnswers(form.current);
            }}
          />
        </Questionnaire>
      </GateCardShell>
    </div>
  );
}
