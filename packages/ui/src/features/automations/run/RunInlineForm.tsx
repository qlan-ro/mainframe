import { useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireItem,
  QuestionnaireChoices,
  QuestionnaireChoice,
  QuestionnaireInput,
  QuestionnaireTitle,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireSubmit,
} from '@/components/ui/questionnaire';
import type { AutomationFormField, AutomationInteractionSummary } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';

type Value = string | string[];
type Answers = Record<string, Value>;

interface FieldProps {
  field: AutomationFormField;
  value?: Value;
  set: (v: Value) => void;
  id: string;
  title: string;
}
function Field({ field, value, set, id, title }: FieldProps) {
  const label = field.label || field.key;
  const selected = Array.isArray(value) ? value : [];
  const input = { 'data-testid': `${id}-input`, 'aria-label': label, value: typeof value === 'string' ? value : '' };
  return (
    <QuestionnaireItem name={field.key} data-testid={id} multiple={field.type === 'multi'} aria-label={label}>
      {label !== title && (
        <QuestionnaireTitle className="mb-1 text-body">
          {label}
          {field.required ? ' *' : ''}
        </QuestionnaireTitle>
      )}
      {field.type === 'choice' || field.type === 'multi' ? (
        <QuestionnaireChoices>
          {field.options?.map((option) => (
            <QuestionnaireChoice
              key={option}
              value={option}
              data-testid={`${id}-option-${option}`}
              checked={field.type === 'choice' ? value === option : selected.includes(option)}
              onChange={(e) =>
                set(
                  field.type === 'choice'
                    ? option
                    : e.target.checked
                      ? [...selected, option]
                      : selected.filter((v) => v !== option),
                )
              }
            >
              {option}
            </QuestionnaireChoice>
          ))}
        </QuestionnaireChoices>
      ) : field.type === 'textarea' ? (
        <Textarea {...input} onChange={(e) => set(e.target.value)} />
      ) : (
        <QuestionnaireInput {...input} type={field.type} onChange={(e) => set(e.target.value)} />
      )}
    </QuestionnaireItem>
  );
}

interface Props {
  interaction: AutomationInteractionSummary;
  onSubmitted: () => void;
  testId: string;
}
function useAnswers({ interaction, onSubmitted }: Props) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const resolve = useAutomationsStore((s) => s.resolveInteraction);
  const [answers, update] = useState<Answers>({});
  const [item, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const fields = interaction.fields.filter((f) => !f.showWhen || answers[f.showWhen.key] === f.showWhen.equals);
  const missing = (f: AutomationFormField) => f.required && !answers[f.key]?.length;
  const current = fields.find((f) => f.key === item) ?? fields[0];
  async function submit() {
    if (busy || fields.some(missing)) return;
    setBusy(true);
    setError(false);
    try {
      const response = Object.fromEntries(
        fields.filter((f) => answers[f.key]?.length).map((f) => [f.key, answers[f.key]]),
      );
      await gateway.respondInteraction(interaction.id, response);
      resolve(interaction.id);
      onSubmitted();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return { fields, current, missing, busy, error, submit, answers, update, select };
}
export function RunInlineForm(props: Props) {
  const { interaction, testId } = props;
  const { fields, current, missing, busy, error, submit, answers, update, select } = useAnswers(props);
  return (
    <Questionnaire
      data-testid={testId}
      className="gap-2 rounded-lg border border-border bg-card p-3 focus-within:border-primary"
      aria-label={interaction.title}
      item={current?.key}
      onItemChange={select}
      shortcuts="numbers"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {fields.map((f) => (
        <Field
          key={f.key}
          field={f}
          title={interaction.title}
          value={answers[f.key]}
          id={`${testId}-field-${f.key}`}
          set={(v) => update({ ...answers, [f.key]: v })}
        />
      ))}
      {error && (
        <span role="alert" className="text-meta text-fail">
          Couldn’t send your answer. Try again.
        </span>
      )}
      <QuestionnaireActions className="justify-end">
        <QuestionnairePrevious disabled={busy} data-testid={`${testId}-back`}>
          Back
        </QuestionnairePrevious>
        <QuestionnaireNext disabled={busy || !!(current && missing(current))} data-testid={`${testId}-next`} />
        {fields.length ? (
          <QuestionnaireSubmit disabled={busy || fields.some(missing)} data-testid={`${testId}-submit`} />
        ) : (
          <Button type="button" busy={busy} data-testid={`${testId}-submit`} onClick={submit}>
            Submit
          </Button>
        )}
      </QuestionnaireActions>
    </Questionnaire>
  );
}
