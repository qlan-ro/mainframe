/** The question a run stopped at, on the same card an agent asks with in a chat. */
import { FieldMessage } from '@/components/ui/field-feedback';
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
import {
  GATE_BUTTON,
  GATE_PRIMARY,
  GATE_WORD,
  GATE_WORDS,
  GateCardShell,
  QUESTION_COUNTER,
  QUESTION_INSET,
} from '@/features/chat/gates/shared/GateShell';
import { cn } from '@/lib/utils';
import type { AutomationInteractionSummary } from '../contract';
import { RunQuestionField } from './RunQuestionField';
import { useRunAnswers } from './use-run-answers';

const PRIMARY = cn(GATE_BUTTON, GATE_PRIMARY);

export interface RunInlineFormProps {
  interaction: AutomationInteractionSummary;
  /** Which pass asks, inside a block. */
  place?: string;
  onSubmitted: () => void;
  testId: string;
}

type Form = ReturnType<typeof useRunAnswers>;

function Progress() {
  return (
    <QuestionnaireProgress
      className={QUESTION_COUNTER}
      render={(props, state) => (
        <span {...props}>
          {state.current} of {state.total}
        </span>
      )}
    />
  );
}

function Actions({ form, testId }: { form: Form; testId: string }) {
  const { fields, current, busy, waiting, skip, submit } = form;
  return (
    <QuestionnaireActions className={cn('pr-4 pb-3.5', QUESTION_INSET, GATE_WORDS)}>
      <QuestionnairePrevious variant="ghost" className={GATE_WORD} disabled={busy} data-testid={`${testId}-back`}>
        Back
      </QuestionnairePrevious>
      <QuestionnaireSkip
        variant="ghost"
        className={GATE_WORD}
        disabled={busy}
        data-testid={`${testId}-skip`}
        onClick={() => current && skip(current.key)}
      >
        Skip
      </QuestionnaireSkip>
      <div className="flex-1" />
      {fields.length > 0 ? (
        <>
          <QuestionnaireNext className={PRIMARY} disabled={busy || waiting} data-testid={`${testId}-next`} />
          <QuestionnaireSubmit className={PRIMARY} disabled={busy || waiting} data-testid={`${testId}-submit`} />
        </>
      ) : (
        <Button className={PRIMARY} busy={busy} data-testid={`${testId}-submit`} onClick={() => void submit()}>
          Continue
        </Button>
      )}
    </QuestionnaireActions>
  );
}

export function RunInlineForm({ interaction, place, onSubmitted, testId }: RunInlineFormProps) {
  const form = useRunAnswers(interaction, onSubmitted);
  const { fields, answers, error } = form;
  const several = fields.length > 1;
  return (
    <GateCardShell accent="question" className="relative" data-testid={`${testId}-card`}>
      <Questionnaire
        data-testid={testId}
        aria-label={interaction.title}
        item={form.current?.key}
        onItemChange={form.select}
        shortcuts="numbers"
        onSubmit={(e) => {
          e.preventDefault();
          void form.submit();
        }}
      >
        {several && <Progress />}
        {fields.length === 0 && <h3 className="px-4 pt-3.5 pb-2.5 text-title font-semibold">{interaction.title}</h3>}
        {fields.map((f) => (
          <RunQuestionField
            key={f.key}
            field={f}
            title={interaction.title}
            place={place}
            counted={several}
            value={answers[f.key]}
            skippedBefore={form.skippedBefore(f.key)}
            onChange={(value) => form.answer(f.key, value)}
            onStatusChange={(status) => form.setStatus(f.key, status)}
            id={`${testId}-field-${f.key}`}
          />
        ))}
        {error !== null && (
          <div className={cn('pr-4 pb-2', QUESTION_INSET)}>
            <FieldMessage error={`Couldn’t send your answer. ${error || 'Try again.'}`} />
          </div>
        )}
        <Actions form={form} testId={testId} />
      </Questionnaire>
    </GateCardShell>
  );
}
