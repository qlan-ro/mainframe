import type { AskUserQuestionAnswer } from '@qlan-ro/mainframe-types';

export const ANSWER_PREFIX = 'The user answered: ';

interface Question {
  question: string;
  multiSelect?: boolean;
  options?: { label: string }[];
}

export function recoverQuestionAnswers(reply: string, questions: readonly Question[]): AskUserQuestionAnswer[] {
  if (!reply.startsWith(ANSWER_PREFIX)) return [];
  const suffix = reply.lastIndexOf('". Read the answers carefully');
  const body = reply.slice(ANSWER_PREFIX.length, suffix === -1 ? undefined : suffix + 1);
  const matches = questions
    .flatMap((question) => {
      const marker = `"${question.question}"="`;
      const start = body.indexOf(marker);
      return start === -1 ? [] : [{ question, start, valueStart: start + marker.length }];
    })
    .sort((a, b) => a.start - b.start);

  return matches.flatMap(({ question, valueStart }, index) => {
    const segment = body.slice(valueStart, matches[index + 1]?.start).trimEnd();
    const quoted = segment.replace(/,$/, '').trimEnd();
    if (!quoted.endsWith('"')) return [];
    const value = quoted.slice(0, -1);
    const labels = value.split(',').map((label) => label.trim());
    const listed = labels.every((label) => question.options?.some((option) => option.label === label));
    return [{ question: question.question, answer: question.multiSelect && listed ? labels : [value] }];
  });
}
