import type { QuestionArg } from '@qlan-ro/mainframe-client-core/transcript/tools/markers/question-record';

export interface AskQuestion extends QuestionArg {
  /** False when the choices are the only answers. */
  isOther?: boolean;
  /** The field of a provider's form, which takes only what its schema says. */
  schema?: { type?: unknown };
  required?: boolean;
}

/** Mirrors `takes_text` in `mainframe-acp/src/gate_questions.rs`. */
export const takesTyped = ({ options, schema, isOther }: AskQuestion) =>
  !options?.length || (!schema && isOther !== false);

/** Why the field can't take the typed answer. */
export function typedError({ schema }: AskQuestion, typed: string): string | undefined {
  const text = typed.trim();
  if (!text) return undefined;
  if (schema?.type === 'integer' && !(/^[+-]?\d+$/.test(text) && Number.isSafeInteger(Number(text))))
    return 'Enter a whole number.';
  if (schema?.type === 'number' && !Number.isFinite(Number(text))) return 'Enter a number.';
  return undefined;
}

/**
 * The key a question's answer travels under: its Codex id when it has one
 * (Codex may ask two questions with the same text), else its text, which is
 * what the Claude CLI reads and which it keeps unique within a call.
 */
export const answerKey = (question: { id?: string; question: string }) => question.id || question.question;

/** One question's answer as the daemon stores it (`claude-question-answers/<toolUseId>.json`). */
export interface QuestionSelection {
  options: string[];
  other?: string;
  otherIndex?: number;
}

/**
 * What the questionnaire holds for one question: the chosen options and the
 * typed answer. There is no separate note: the owner writes one in "Other".
 */
export interface QuestionPick {
  options: string[];
  other: string;
}

/** The form field each question's answer controls share. */
export const questionField = (index: number) => `q${index}`;

/**
 * Reads each question's answer from the questionnaire's form. A choice counts
 * when its native control is checked; the typed answer counts only while the
 * primitive gives it the field name, which it does only while it is selected
 * (a single-choice question selects either a choice or the typed answer).
 */
export function readPicks(form: HTMLFormElement, count: number): QuestionPick[] {
  return Array.from({ length: count }, (_, index) => {
    const field = questionField(index);
    const checked = form.querySelectorAll<HTMLInputElement>(
      `input[type=radio][name="${field}"]:checked, input[type=checkbox][name="${field}"]:checked`,
    );
    const typed = form.querySelector<HTMLInputElement>(`input[type=text][name="${field}"]`);
    return {
      options: Array.from(checked, (input) => input.value),
      other: typed?.value.trim() ?? '',
    };
  });
}

/**
 * Everything the form shows. A typed answer that isn't the selected one is kept only beside the single
 * choice that took its place: alone it belongs to a skipped question, and would come back as the answer.
 */
export function readEntries(form: HTMLFormElement, count: number): QuestionPick[] {
  const items = form.querySelectorAll('fieldset');
  return readPicks(form, count).map(({ options }, index) => {
    const typed = items[index]?.querySelector<HTMLInputElement>('input[type=text]');
    const kept = typed?.name || items[index]?.querySelector('input[type=radio]:checked');
    return { options, other: (kept && typed?.value) || '' };
  });
}

export const hasEntries = (picks: readonly QuestionPick[] = []) =>
  picks.some(({ options, other }) => options.length > 0 || other !== '');

/**
 * The CLI's answer map and the saved answers, each keyed by `answerKey`. A
 * question with no choice and no typed answer (skipped, or left open) is in neither.
 */
export function assembleAnswers(questions: readonly AskQuestion[], picks: readonly (QuestionPick | undefined)[]) {
  const answers: Record<string, string | string[]> = {};
  const structured: Record<string, QuestionSelection> = {};
  questions.forEach((question, index) => {
    const pick = picks[index];
    if (!pick) return;
    const chosen = pick.other ? [...pick.options, pick.other] : pick.options;
    if (!chosen.length) return;
    const key = answerKey(question);
    answers[key] = question.multiSelect ? chosen : chosen[0]!;
    structured[key] = { options: pick.options, ...(pick.other && { other: pick.other }) };
  });
  return { answers, structured };
}
