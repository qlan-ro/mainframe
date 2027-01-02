/**
 * What an AskUserQuestion call's frozen record shows, rebuilt from the call
 * alone, so a reload draws what the live card drew.
 *
 * The questions and options come from the call's input. The answers come from
 * the result, best source first:
 * 1. the daemon's saved answers (`claude-question-answers/<toolUseId>.json`),
 *    which reach the result as `askUserQuestion` entries with `choices`;
 * 2. the CLI's own answer map (`answers` on the result or the input);
 * 3. the reply text, parsed (the daemon's entries without `choices`, else
 *    `recoverQuestionAnswers` here);
 * 4. none: a result nothing decodes marks every question "Answer not recorded"
 *    (`QuestionCard`'s open status), unless it is a skip or a refusal.
 *
 * "Not answered" is kept for a question a decoded answer set leaves out.
 */
import type { AskUserQuestionAnswer } from '@qlan-ro/mainframe-types';
import { resolveToolStatus } from '../../view-model/turn/tool-status';
import { record } from '../../view-model/turn/values';
import type { ToolPart } from '../../view-model/turn/types';
import { recoverQuestionAnswers, structuredQuestionAnswers } from './question-reply';

export interface QuestionArg {
  /** Codex's question id; two Codex questions may share their text. */
  id?: string;
  question: string;
  header?: string;
  options?: { label: string; description?: string }[];
  multiSelect?: boolean;
}

/** One question as the frozen card draws it. `status` is set only on a question left without an answer. */
export interface QuestionRecord {
  question: QuestionArg;
  chosen: string[];
  other?: string;
  notes?: string;
  preview?: string;
  status?: string;
}

export const NOT_RECORDED = 'Answer not recorded';
export const NOT_ANSWERED = 'Not answered';

const textOr = <T>(value: unknown, without: T) => (typeof value === 'string' ? value : without);

/** A question as the agent sent it. What it wrote in the wrong format counts as missing. */
function readQuestion(raw: unknown): QuestionArg {
  const asked = record(raw) ?? { question: raw };
  const options = Array.isArray(asked.options) ? asked.options : [];
  return {
    ...asked,
    id: textOr(asked.id, undefined),
    question: textOr(asked.question, ''),
    header: textOr(asked.header, undefined),
    options: options.flatMap((option) => {
      const { label, description, ...rest } = record(option) ?? {};
      if (typeof label !== 'string' || !label.trim()) return [];
      return [{ ...rest, label, description: textOr(description, undefined) }];
    }),
    multiSelect: asked.multiSelect === true,
  };
}

export const readQuestions = (questions: unknown): QuestionArg[] =>
  Array.isArray(questions) ? questions.map(readQuestion) : [];

export const questionsOf = (part: ToolPart) => readQuestions(record(part.args)?.questions);

function hasStructure(entry: unknown): boolean {
  const value = record(entry);
  return Array.isArray(value?.choices) || typeof value?.other === 'string';
}

export function questionFailed(part: ToolPart): boolean {
  if (replyOf(part) === '{"questionReplyOrigin":"synthetic"}') return true;
  const status = resolveToolStatus(part, new Set());
  return status === 'failed' || status === 'stopped' || status === 'denied';
}

function resolveAnswers(part: ToolPart, questions: readonly QuestionArg[], reply: string): AskUserQuestionAnswer[] {
  if (questionFailed(part) || reply === '{"questionReplyOrigin":"unverified"}') return [];
  const result = record(part.result);
  const entries = Array.isArray(result?.askUserQuestion) ? (result.askUserQuestion as AskUserQuestionAnswer[]) : [];
  if (entries.some(hasStructure)) return entries;
  const native =
    structuredQuestionAnswers(result?.answers, questions) ??
    structuredQuestionAnswers(record(part.args)?.answers, questions);
  if (native) return native;
  return entries.length ? entries : recoverQuestionAnswers(reply, questions);
}

/**
 * Each answer with the question it answers: the question with its Codex id,
 * else the first question with its text not already answered, else (a
 * question the CLI reworded) the unanswered question in its place.
 */
function matchAnswers(answers: readonly AskUserQuestionAnswer[], questions: readonly QuestionArg[]) {
  const taken = new Set<QuestionArg>();
  const claim = (question: QuestionArg | undefined) => {
    if (question) taken.add(question);
    return question;
  };
  const byId = (id: string | undefined) => (id ? questions.find((question) => question.id === id) : undefined);
  const byText = (text: string) => questions.find((question) => !taken.has(question) && question.question === text);
  const named = answers.map((entry) => claim(byId(entry.questionId) ?? byText(entry.question)));
  return answers.map((entry, index) => {
    const asked = questions[index];
    const inPlace = () => (asked && !taken.has(asked) ? claim(asked) : undefined);
    return { entry, question: named[index] ?? inPlace() ?? { question: entry.question } };
  });
}

/** A chosen label the agent never offered is the viewer's own answer. */
function answered(entry: AskUserQuestionAnswer, question: QuestionArg): QuestionRecord {
  const offered = new Set((question.options ?? []).map(({ label }) => label));
  const picked = entry.choices ?? entry.answer;
  const chosen = picked.filter((label) => offered.has(label));
  const typed = entry.other ?? (picked.filter((label) => !offered.has(label)).join(', ') || undefined);
  return { question, chosen, other: typed, notes: entry.notes, preview: entry.preview };
}

export function replyOf(part: ToolPart): string {
  const content = typeof part.result === 'string' ? part.result : record(part.result)?.content;
  return typeof content === 'string' ? content : '';
}

/**
 * Every question in the order asked, answered or not, then any answer whose
 * question is gone from the input. `openStatus` says how the questions stand
 * when no answer decoded; once one did, the others are "Not answered".
 */
export function questionRecords(part: ToolPart, openStatus: string): QuestionRecord[] {
  const questions = questionsOf(part);
  const reply = replyOf(part);
  const answers = resolveAnswers(part, questions, reply);
  const status = answers.length ? NOT_ANSWERED : openStatus;
  const matched = matchAnswers(answers, questions);
  const byQuestion = new Map(matched.map(({ entry, question }) => [question, entry]));
  const asked = questions.map((question) => {
    const entry = byQuestion.get(question);
    return entry ? answered(entry, question) : { question, chosen: [], status };
  });
  const strays = matched.filter(({ question }) => !questions.includes(question));
  return [...asked, ...strays.map(({ entry, question }) => answered(entry, question))];
}
