/**
 * The AskUserQuestion gate (and Codex's `requestUserInput`, which the daemon
 * hands over as the same request) on shadcn Questionnaire: one item per
 * question, shown one at a time, native radios and checkboxes, number
 * shortcuts, arrow keys, Enter to continue and ⌘/Ctrl+Enter from anywhere.
 *
 * One addition sits beside the kit's own parts, as the owner decided (#472):
 * the whole-request Skip is a plain button next to the per-question
 * `QuestionnaireSkip`. There is no note field: the owner writes notes in
 * "Other". Next and Submit wait for an answer or a skip, as the docs'
 * Navigation State example does.
 */
import { useCallback, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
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
import { AskQuestionStep } from './AskQuestionStep';
import { assembleAnswers, questionField, readEntries, readPicks, type AskQuestion } from './answers';
import { questionDrafts } from './gate-drafts';
import { askerParts, type GateContext, type ReplyFn } from './gate-types';
import { visibleLine } from './visible-text';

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

/** The kit's Back and Skip, Skip all (the owner's addition, #472), then its Next or Submit on the right. */
function GateActions({ several, waiting, onSkipAll }: { several: boolean; waiting: boolean; onSkipAll: () => void }) {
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
      <Button variant="outline" size="sm" className={OUTLINE} data-testid="chat-question-skip" onClick={onSkipAll}>
        {several ? 'Skip all' : 'Skip'}
      </Button>
      <div data-gate-action-spacer className="flex-1" />
      <QuestionnaireNext className={PRIMARY} data-testid="chat-question-next" disabled={waiting}>
        Next
      </QuestionnaireNext>
      <QuestionnaireSubmit className={PRIMARY} data-testid="chat-question-submit" disabled={waiting}>
        Submit
      </QuestionnaireSubmit>
    </QuestionnaireActions>
  );
}

export function AskUserQuestionGate(props: AskUserQuestionGateProps) {
  const { entry, reply, context } = props;
  const questions = (entry.request.input.questions as AskQuestion[] | undefined) ?? EMPTY_QUESTIONS;
  const { draft, item, setItem, form } = useKeptEntries(props, questions.length);
  const { statuses, onStatusChange } = useStatuses();
  const waiting = (statuses[Number(item.slice(1))] ?? 'unanswered') === 'unanswered';
  const several = questions.length > 1;
  const asker = visibleLine(askerParts(context, true).join(' · '));

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const picks = readPicks(event.currentTarget, questions.length);
    const { answers, structured } = assembleAnswers(questions, picks);
    // Every question skipped one by one is the whole request skipped.
    const none = Object.keys(answers).length === 0;
    void reply(buildAskUserQuestionResponse(entry, none ? undefined : answers, structured));
  };

  return (
    <div data-testid="chat-question-gate" role="group" aria-label="Question from the agent">
      <GateCardShell className="relative">
        <Questionnaire ref={form} item={item} onItemChange={setItem} shortcuts="numbers" onSubmit={submit}>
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
          <GateActions
            several={several}
            waiting={waiting}
            onSkipAll={() => void reply(buildAskUserQuestionResponse(entry, undefined))}
          />
        </Questionnaire>
      </GateCardShell>
    </div>
  );
}
