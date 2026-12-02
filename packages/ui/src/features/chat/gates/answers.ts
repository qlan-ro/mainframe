export interface AskQuestion {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
}

/** One question's answer as the daemon stores it (`claude-question-answers/<toolUseId>.json`). */
export interface QuestionSelection {
  options: string[];
  other?: string;
  otherIndex?: number;
  notes?: string;
}

/** What the questionnaire holds for one question: the chosen options, the typed answer, the note. */
export interface QuestionPick {
  options: string[];
  other: string;
  notes: string;
}

/** The form field each question's answer controls share. */
export const questionField = (index: number) => `q${index}`;
/** The form field of each question's note. */
export const noteField = (index: number) => `note-${index}`;

/**
 * Reads each question's answer from the questionnaire's form. A choice counts
 * when its native control is checked; the typed answer counts only while the
 * primitive gives it the field name, which it does only while it is selected
 * (a single-choice question selects either a choice or the typed answer).
 */
export function readPicks(form: HTMLFormElement, count: number): QuestionPick[] {
  const data = new FormData(form);
  return Array.from({ length: count }, (_, index) => {
    const field = questionField(index);
    const checked = form.querySelectorAll<HTMLInputElement>(
      `input[type=radio][name="${field}"]:checked, input[type=checkbox][name="${field}"]:checked`,
    );
    const typed = form.querySelector<HTMLInputElement>(`input[type=text][name="${field}"]`);
    return {
      options: Array.from(checked, (input) => input.value),
      other: typed?.value.trim() ?? '',
      notes: String(data.get(noteField(index)) ?? '').trim(),
    };
  });
}

/**
 * The CLI's three answer shapes. A question with no choice and no typed answer
 * (skipped, or left open) is in none of them; a note travels only with an
 * answer, so the CLI never writes "(no option selected)".
 */
export function assembleAnswers(questions: readonly AskQuestion[], picks: readonly (QuestionPick | undefined)[]) {
  const answers: Record<string, string | string[]> = {};
  const structured: Record<string, QuestionSelection> = {};
  const annotations: Record<string, { notes: string }> = {};
  questions.forEach(({ question, multiSelect }, index) => {
    const pick = picks[index];
    if (!pick) return;
    const chosen = pick.other ? [...pick.options, pick.other] : pick.options;
    if (!chosen.length) return;
    answers[question] = multiSelect ? chosen : chosen[0]!;
    structured[question] = {
      options: pick.options,
      ...(pick.other && { other: pick.other }),
      ...(pick.notes && { notes: pick.notes }),
    };
    if (pick.notes) annotations[question] = { notes: pick.notes };
  });
  return { answers, structured, annotations };
}
