/** What the person entered in a run's question so far, and sending it. */
import { useEffect, useState } from 'react';
import type { QuestionnaireItemStatus } from '@shadcn/react/questionnaire';
import type { AutomationFormField, AutomationInteractionSummary } from '../contract';
import { keepAnswers, readAnswers, type AnswerValue, type KeptAnswers } from '../data/kept-answers';
import { useAutomationsStore } from '../data/use-automations-store';

type Answers = KeptAnswers['answers'];

/** A field that belongs to a choice is asked only after that choice. */
const askedFields = (fields: AutomationFormField[], answers: Answers) =>
  fields.filter((f) => !f.showWhen || answers[f.showWhen.key] === f.showWhen.equals);

/** The answers, the skips and the question on screen, as they were when this question was last shown. */
function useEntered({ id, runId }: AutomationInteractionSummary) {
  const [kept] = useState(() => readAnswers(id));
  const [answers, setAnswers] = useState<Answers>(kept?.answers ?? {});
  const [skipped, setSkipped] = useState(kept?.skipped ?? []);
  const [item, select] = useState(kept?.item);
  useEffect(() => {
    if (item || Object.keys(answers).length) keepAnswers(id, { runId, answers, skipped, item });
  }, [id, runId, answers, skipped, item]);
  const skippedBefore = (key: string) => !!kept?.skipped.includes(key) && skipped.includes(key);
  return { answers, setAnswers, setSkipped, skippedBefore, item, select };
}

export function useRunAnswers(interaction: AutomationInteractionSummary, onSubmitted: () => void) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const resolve = useAutomationsStore((s) => s.resolveInteraction);
  const { answers, setAnswers, setSkipped, skippedBefore, item, select } = useEntered(interaction);
  const [statuses, setStatuses] = useState<Record<string, QuestionnaireItemStatus>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = askedFields(interaction.fields, answers);
  const missing = (f: AutomationFormField) => f.required && !answers[f.key]?.length;
  const current = fields.find((f) => f.key === item) ?? fields[0];
  const open = current && (statuses[current.key] ?? 'unanswered') === 'unanswered';

  /** A field this hides starts over when it is asked again. */
  function change(next: Answers) {
    const asked = new Set(askedFields(interaction.fields, next).map((f) => f.key));
    setAnswers(next);
    setStatuses((all) => Object.fromEntries(Object.entries(all).filter(([key]) => asked.has(key))));
    setSkipped((all) => all.filter((key) => asked.has(key)));
  }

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
    skippedBefore,
    answer: (key: string, value: AnswerValue) => {
      change({ ...answers, [key]: value });
      setSkipped((all) => all.filter((k) => k !== key));
    },
    skip: (key: string) => {
      const { [key]: _, ...rest } = answers;
      change(rest);
      setSkipped((all) => [...all.filter((k) => k !== key), key]);
    },
    setStatus: (key: string, status: QuestionnaireItemStatus) =>
      setStatuses((all) => (all[key] === status ? all : { ...all, [key]: status })),
  };
}
