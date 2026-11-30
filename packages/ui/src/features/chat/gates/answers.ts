export interface AskQuestion {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
}

export const OTHER = '__other__';

export interface QuestionSelection {
  options: string[];
  other?: string;
  otherIndex?: number;
}

export function selectedAnswer(selections: ReadonlySet<string> | undefined, otherText: string): QuestionSelection {
  const picks = [...(selections ?? [])].filter(Boolean);
  const options = picks.filter((label) => label !== OTHER);
  const other = selections?.has(OTHER) ? otherText.trim() : '';
  if (!other) return { options };
  const otherIndex = picks.indexOf(OTHER);
  return otherIndex < options.length ? { options, other, otherIndex } : { options, other };
}

export function assembleAnswers(
  questions: AskQuestion[],
  selections: ReadonlyMap<number, ReadonlySet<string>>,
  otherText: ReadonlyMap<number, string>,
) {
  const entries = questions.map((q, i) => {
    const selected = selections.get(i);
    const selection = selectedAnswer(selected, otherText.get(i) ?? '');
    const chosen = [...(selected ?? [])]
      .map((label) => (label === OTHER ? (selection.other ?? '') : label))
      .filter(Boolean);
    return { question: q.question, multiSelect: q.multiSelect, chosen, selection };
  });
  const structured = Object.fromEntries(entries.map(({ question, selection }) => [question, selection]));
  const answers = Object.fromEntries(
    entries.map(({ question, multiSelect, chosen }) => [question, multiSelect ? chosen : (chosen[0] ?? '')]),
  );
  return { answers, structured };
}
