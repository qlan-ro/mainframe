import type { AskUserQuestionAnswer } from '@qlan-ro/mainframe-types';
import { record } from '../../view-model/turn/values';

const CURRENT_PREFIX = 'The user answered: ';
const PREFIXES = [CURRENT_PREFIX, 'User has answered your questions: ', 'Your questions have been answered: '];
const SUFFIXES = [
  ". You can now continue with the user's answers in mind.",
  '. You can now continue with these answers in mind.',
];

interface Question {
  id?: string;
  question: string;
  multiSelect?: boolean;
  options?: { label: string }[];
}

function selections(value: string, question: Question, legacy: boolean): string[] {
  if (!question.multiSelect) return [value];
  if (legacy)
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  const labels = (question.options ?? [])
    .map(({ label }) => label)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const answers: string[] = [];
  let rest = value;
  while (true) {
    const label = labels.find((label) => rest === label || rest.startsWith(label + ', '));
    if (!label) return [...answers, rest];
    answers.push(label);
    if (rest === label) return answers;
    rest = rest.slice(label.length + 2);
  }
}

export function recoverQuestionAnswers(reply: string, questions: readonly Question[]): AskUserQuestionAnswer[] {
  const prefix = PREFIXES.find((prefix) => reply.startsWith(prefix));
  if (!prefix) return [];
  let body = reply.slice(prefix.length).trimEnd();
  const legacy = prefix !== CURRENT_PREFIX;
  const suffix = SUFFIXES.find((suffix) => body.endsWith(suffix));
  const instruction = legacy ? -1 : body.lastIndexOf('". Read the answers carefully');
  if (instruction !== -1) body = body.slice(0, instruction + 1);
  else if (suffix) body = body.slice(0, -suffix.length);
  else if (body.endsWith('".')) body = body.slice(0, -1);
  if (!body.endsWith('"')) return [];

  const answers: AskUserQuestionAnswer[] = [];
  for (const question of [...questions].reverse()) {
    const marker = `"${question.question}"="`;
    const separator = `", ${marker}`;
    const boundary = body.lastIndexOf(separator);
    const first = body.startsWith(marker);
    if (!first && boundary === -1) continue;
    const start = first ? marker.length : boundary + separator.length;
    const value = body.slice(start, -1);
    answers.push({ question: question.question, answer: selections(value, question, legacy) });
    if (first) return answers.reverse();
    body = body.slice(0, boundary + 1);
  }
  return [];
}

/**
 * An answer map's entries, in question order. The map is keyed by Codex
 * question id when any key is one (the record Mainframe keeps for Codex),
 * else by question text (the Claude CLI's map, or an older client's).
 */
export function structuredQuestionAnswers(value: unknown, questions: readonly Question[]) {
  const answers = record(value);
  if (!answers) return undefined;
  const has = (key: string | undefined): key is string =>
    key !== undefined && Object.prototype.hasOwnProperty.call(answers, key);
  const byId = questions.some(({ id }) => has(id));
  return questions.flatMap(({ id, question }) => {
    const key = byId ? id : question;
    const answer = has(key) ? answers[key] : undefined;
    const entry = (labels: string[]): AskUserQuestionAnswer => ({
      question,
      answer: labels,
      ...(id && { questionId: id }),
    });
    if (typeof answer === 'string') return [entry([answer])];
    if (Array.isArray(answer) && answer.every((label): label is string => typeof label === 'string')) {
      return [entry(answer)];
    }
    return [];
  });
}
