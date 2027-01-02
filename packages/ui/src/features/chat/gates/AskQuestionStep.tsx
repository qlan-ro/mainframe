/**
 * One AskUserQuestion question as a shadcn Questionnaire item: a fieldset
 * named by the question, native radios (or checkboxes for a multi-select),
 * and the freeform input as "Other", where the owner also writes any note.
 */
import { useId, useState } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import {
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import { questionField, takesTyped, typedError, type AskQuestion, type QuestionPick } from './answers';
import { QuestionChoiceText } from './question-choice';
import { QuestionHeadRow } from './question-head';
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
    <QuestionHeadRow counted={counted}>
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
    </QuestionHeadRow>
  );
}

export function AskQuestionStep({ question, index, asker, counted, entered, onStatusChange }: AskQuestionStepProps) {
  const titleId = useId();
  const [typed, setTyped] = useState(entered?.other ?? '');
  const error = typedError(question, typed);
  return (
    <QuestionnaireItem
      name={questionField(index)}
      multiple={Boolean(question.multiSelect)}
      required={question.required === true}
      invalid={error !== undefined}
      aria-labelledby={titleId}
      onStatusChange={(status) => onStatusChange(index, status)}
    >
      <QuestionHead question={question} asker={asker} counted={counted} titleId={titleId} />
      <QuestionnaireChoices className="px-4 pb-2">
        {question.options?.map((opt) => {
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
        {takesTyped(question) && (
          <QuestionnaireInput
            data-testid={`chat-question-other-input-${index}`}
            aria-label="Other answer"
            defaultValue={entered?.other}
            onChange={(event) => setTyped(event.target.value)}
            className="mt-2 mb-1.5"
            placeholder="Other: write your own answer"
          />
        )}
        {error && <QuestionnaireError className="pb-1.5">{error}</QuestionnaireError>}
      </QuestionnaireChoices>
    </QuestionnaireItem>
  );
}
