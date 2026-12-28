/**
 * One AskUserQuestion question as a shadcn Questionnaire item: a fieldset
 * named by the question, native radios (or checkboxes for a multi-select),
 * and the freeform input as "Other", where the owner also writes any note.
 */
import { useId } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import { QuestionIcon } from '@/components/ui/glyphs';
import {
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import { cn } from '@/lib/utils';
import { GATE_BODY_INSET } from './shared/GateShell';
import { questionField, type AskQuestion, type QuestionPick } from './answers';
import { QuestionChoiceText } from './question-choice';
import { visibleLine, visibleText } from './visible-text';

export interface AskQuestionStepProps {
  question: AskQuestion;
  index: number;
  /** Who asks and how many wait, already made visible (G5). */
  asker: string;
  /** Leaves room for the progress counter in the card's corner. */
  counted: boolean;
  /** What was entered before the card was last taken away. */
  entered: QuestionPick | undefined;
  onStatusChange: (index: number, status: QuestionnaireItemStatus) => void;
}

/** The question is the title; its context sits under it, with no label above (G4). */
export function QuestionHead({
  question,
  asker,
  counted,
  titleId,
}: Omit<AskQuestionStepProps, 'index' | 'entered' | 'onStatusChange'> & { titleId: string }) {
  // The agent's words: nothing in them hides. Reading order is the language's own, kept apart from the rest.
  const header = question.header && visibleLine(question.header);
  const details = [header, question.multiSelect ? 'select all that apply' : undefined].filter(Boolean).join(' · ');
  return (
    <div className={cn('flex items-start gap-2.5 px-4 pt-3 pb-2', counted && 'pr-16')}>
      <span
        data-testid="gate-head-tile"
        className="mt-px inline-flex size-6 shrink-0 items-center justify-center rounded-sm bg-primary/12 text-accent-ink"
      >
        <QuestionIcon className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <QuestionnaireTitle id={titleId} render={<h3 />} data-testid="chat-question-text">
          <bdi>{visibleText(question.question ?? '')}</bdi>
        </QuestionnaireTitle>
        {(details || asker) && (
          <QuestionnaireDescription render={<span />} data-testid="chat-question-context" className="mt-0.5">
            {details && <bdi>{details}</bdi>}
            {details && asker && ' · '}
            {asker && (
              <span dir="ltr" className="stored-order">
                {asker}
              </span>
            )}
          </QuestionnaireDescription>
        )}
      </div>
    </div>
  );
}

export function AskQuestionStep({ question, index, asker, counted, entered, onStatusChange }: AskQuestionStepProps) {
  const titleId = useId();
  return (
    <QuestionnaireItem
      name={questionField(index)}
      multiple={Boolean(question.multiSelect)}
      aria-labelledby={titleId}
      onStatusChange={(status) => onStatusChange(index, status)}
    >
      <QuestionHead question={question} asker={asker} counted={counted} titleId={titleId} />
      <QuestionnaireChoices className={cn('pr-4 pb-2', GATE_BODY_INSET)}>
        {question.options.map((opt) => {
          const testId = `chat-question-option-${index}-${opt.label}`;
          return (
            <QuestionnaireChoice
              key={opt.label}
              value={opt.label}
              defaultChecked={entered?.options.includes(opt.label)}
              data-testid={testId}
            >
              <QuestionChoiceText label={opt.label} description={opt.description} testId={testId} />
            </QuestionnaireChoice>
          );
        })}
        <QuestionnaireInput
          data-testid={`chat-question-other-input-${index}`}
          aria-label="Other answer"
          defaultValue={entered?.other}
          placeholder="Other: write your own answer"
        />
      </QuestionnaireChoices>
    </QuestionnaireItem>
  );
}
