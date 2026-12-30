import type { Chat, ControlRequest } from '@qlan-ro/mainframe-types';

export interface SessionPeek {
  /** What the session says or asks, in short paragraphs. */
  text: string[];
  options?: string[];
}

interface Question {
  question: string;
  options?: { label: string }[];
}

const plain = (markdown: string) =>
  markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();

export const paragraphs = (markdown: string) =>
  plain(markdown)
    .split(/\n{2,}/)
    .filter(Boolean);

const textOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** The question, the plan or the command a waiting session stands at. */
export function peekRequest({ input, decisionReason }: ControlRequest): SessionPeek {
  const questions = Array.isArray(input.questions) ? (input.questions as Question[]) : [];
  const [first] = questions;
  if (first) {
    const more = questions.length - 1;
    return {
      text: [first.question, ...(more ? [`And ${more} more ${more === 1 ? 'question' : 'questions'}`] : [])],
      options: first.options?.map(({ label }) => label),
    };
  }
  const plan = textOf(input.plan);
  if (plan) return { text: paragraphs(plan) };
  const asked = textOf(input.command) ?? textOf(input.file_path) ?? textOf(input.url);
  return { text: [asked, textOf(input.description), textOf(decisionReason)].filter((part) => part !== undefined) };
}

/** What came out of a session that doesn't wait, else its last answer, or why it stopped. */
export function peekChat({ failedAt, failureReason, outcome, lastAnswer }: Chat, failed: boolean): SessionPeek {
  if (failed && failedAt) return { text: [failureReason ?? 'The session stopped with an error.'] };
  if (outcome) return { text: [outcome] };
  return { text: lastAnswer ? paragraphs(lastAnswer) : [] };
}
