/** What the person entered in a run's question so far, and sending it. */
import { useState } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import type { AutomationFormField, AutomationInteractionSummary } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';

export type AnswerValue = string | string[];

export function useRunAnswers(interaction: AutomationInteractionSummary, onSubmitted: () => void) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const resolve = useAutomationsStore((s) => s.resolveInteraction);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [statuses, setStatuses] = useState<Record<string, QuestionnaireItemStatus>>({});
  const [item, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A field that belongs to a choice is asked only after that choice.
  const fields = interaction.fields.filter((f) => !f.showWhen || answers[f.showWhen.key] === f.showWhen.equals);
  const missing = (f: AutomationFormField) => f.required && !answers[f.key]?.length;
  const current = fields.find((f) => f.key === item) ?? fields[0];
  const open = current && (statuses[current.key] ?? 'unanswered') === 'unanswered';

  async function submit() {
    if (busy || fields.some(missing)) return;
    setBusy(true);
    setError(null);
    try {
      const given = fields.filter((f) => answers[f.key]?.length).map((f) => [f.key, answers[f.key]]);
      await gateway.respondInteraction(interaction.id, Object.fromEntries(given));
      resolve(interaction.id);
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return {
    fields,
    answers,
    current,
    select,
    busy,
    error,
    submit,
    /** The question on screen still needs an answer or a skip. */
    waiting: !!open,
    answer: (key: string, value: AnswerValue) => setAnswers((all) => ({ ...all, [key]: value })),
    clear: (key: string) => setAnswers(({ [key]: _, ...rest }) => rest),
    setStatus: (key: string, status: QuestionnaireItemStatus) =>
      setStatuses((all) => (all[key] === status ? all : { ...all, [key]: status })),
  };
}
