/** One field of a run's question, drawn like a question an agent asks in a chat. */
import { useId, type ChangeEvent, type KeyboardEvent } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import {
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireInput,
  QuestionnaireItem,
} from '@/components/ui/questionnaire';
import { QuestionHead } from '@/features/chat/gates/AskQuestionStep';
import { QuestionChoiceText } from '@/features/chat/gates/question-choice';
import { GATE_BODY_INSET } from '@/features/chat/gates/shared/GateShell';
import { cn } from '@/lib/utils';
import type { AutomationFormField } from '../contract';
import type { AnswerValue } from '../data/kept-answers';

export interface RunQuestionFieldProps {
  field: AutomationFormField;
  value?: AnswerValue;
  /** Skipped when this question was last on screen. */
  skippedBefore: boolean;
  onChange: (value: AnswerValue) => void;
  onStatusChange: (status: QuestionnaireItemStatus) => void;
  title: string;
  /** Which pass asks, inside a block. */
  place?: string;
  /** Leaves room for "1 of 3" in the corner. */
  counted: boolean;
  id: string;
}

export function RunQuestionField(props: RunQuestionFieldProps) {
  const { field, title, place = '', counted, id, onStatusChange, skippedBefore } = props;
  const label = field.label || field.key;
  const titleId = useId();
  const choices = field.type === 'choice' || field.type === 'multi';
  return (
    <QuestionnaireItem
      name={field.key}
      data-testid={id}
      multiple={field.type === 'multi'}
      required={!!field.required}
      aria-label={label}
      onStatusChange={onStatusChange}
    >
      <QuestionHead
        titleId={titleId}
        question={{
          question: title,
          header: label === title ? undefined : label,
          multiSelect: field.type === 'multi',
          options: [],
        }}
        asker={place}
        counted={counted}
      />
      <div className={cn('pr-4 pb-2', GATE_BODY_INSET)}>
        {choices ? <Choices {...props} /> : <Text {...props} label={label} />}
        {/* A field can't start out as skipped, so this stands in for an answer. It is never sent. */}
        {skippedBefore && <QuestionnaireInput hidden readOnly value="skipped" />}
      </div>
    </QuestionnaireItem>
  );
}

function Choices({ field, value, onChange, id }: RunQuestionFieldProps) {
  const multi = field.type === 'multi';
  const picked = Array.isArray(value) ? value : value ? [value] : [];
  function toggle(option: string, checked: boolean) {
    if (!multi) onChange(option);
    else onChange(checked ? [...picked, option] : picked.filter((v) => v !== option));
  }
  return (
    <QuestionnaireChoices>
      {field.options?.map((option) => (
        <QuestionnaireChoice
          key={option}
          value={option}
          data-testid={`${id}-option-${option}`}
          checked={picked.includes(option)}
          onChange={(e: ChangeEvent<HTMLInputElement>) => toggle(option, e.target.checked)}
        >
          <QuestionChoiceText label={option} testId={`${id}-option-${option}`} />
        </QuestionnaireChoice>
      ))}
    </QuestionnaireChoices>
  );
}

/** Enter starts a new line in a long text; the form would take it for "next". */
function keepEnter(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) event.stopPropagation();
}

function Text({ field, value, onChange, id, label }: RunQuestionFieldProps & { label: string }) {
  const long = field.type === 'textarea';
  return (
    <QuestionnaireInput
      data-testid={`${id}-input`}
      aria-label={label}
      value={typeof value === 'string' ? value : ''}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      {...(long
        ? {
            render: <textarea onKeyDown={keepEnter} />,
            className: 'field-sizing-content h-auto max-h-60 min-h-20 py-1.5',
          }
        : { type: field.type === 'number' ? 'number' : 'text' })}
    />
  );
}
