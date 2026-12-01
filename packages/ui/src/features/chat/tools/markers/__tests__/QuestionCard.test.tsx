import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import type { ToolPart } from '../../../view-model/turn/types';
import { TranscriptScopeProvider, type TranscriptScope } from '../../../messages/turn/transcript-scope';
import { QuestionCard } from '../QuestionCard';

const questions = [
  { question: 'Which window first?', header: 'Reset order', options: [{ label: 'Weekly' }] },
  { question: 'Ship today?', options: [] },
];
const part = (result: unknown, acpStatus = 'completed') =>
  ({
    type: 'tool-call',
    toolCallId: 'q',
    toolName: 'AskUserQuestion',
    args: { questions },
    result,
    status: { type: 'complete' },
    providerMetadata: { mainframe: { acpStatus } },
  }) as unknown as ToolPart;
const within = (scope: Partial<TranscriptScope>, card: ReactNode) => (
  <TranscriptScopeProvider value={{ rootThreadId: 'r', ancestors: [], pendingToolIds: new Set(), ...scope }}>
    {card}
  </TranscriptScopeProvider>
);

it.each([true, false])('records structured answers and the note (live=%s)', (live) => {
  const askUserQuestion = [
    { question: 'Which window first?', answer: ['Weekly', 'Daily'], notes: 'in that order' },
    { question: 'Ship today?', answer: ['Yes'] },
  ];
  render(within({ live }, <QuestionCard part={part({ content: '', askUserQuestion })} />));
  expect(screen.getByRole('group', { name: 'Question, answered: Which window first?' })).toBeVisible();
  expect(screen.getAllByTestId('chat-ask-header').map((el) => el.textContent)).toEqual([
    'Reset order · answered',
    'Question · answered',
  ]);
  expect(screen.getAllByTestId('chat-ask-answer').map((el) => el.textContent)).toEqual([
    'Weekly',
    'Written by you: Daily',
    'Written by you: Yes',
  ]);
  expect(screen.getAllByTestId('chat-ask-answer').map((el) => el.dataset.listed)).toEqual(['true', 'false', 'false']);
  expect(screen.getByTestId('chat-ask-answer-notes')).toHaveTextContent('Note: “in that order”');
  expect(screen.getByTestId('chat-ask-card').parentElement).toHaveAttribute('data-activity-id', 'q');
});

it.each([
  ['the first', { question: 'Which window first?', answer: ['Weekly'] }, 'Ship today?'],
  ['the second', { question: 'Ship today?', answer: ['Yes'] }, 'Which window first?'],
])('keeps the question left open when only %s was answered', (_which, entry, left) => {
  render(<QuestionCard part={part({ content: '', askUserQuestion: [entry] })} />);
  expect(screen.getByRole('group', { name: `Question, answered: ${entry.question}` })).toBeVisible();
  expect(screen.getByText(left)).toBeVisible();
  expect(screen.getAllByTestId('chat-ask-header')[1]).toHaveTextContent('not answered');
});

it('takes a reworded question for the one in its place', () => {
  const askUserQuestion = [
    { question: 'Which first?', answer: ['Weekly'] },
    { question: 'Ship today?', answer: ['Yes'] },
  ];
  render(<QuestionCard part={part({ content: '', askUserQuestion })} />);
  expect(screen.getAllByTestId('chat-ask-header').map((el) => el.textContent)).toEqual([
    'Reset order · answered',
    'Question · answered',
  ]);
});

it.each<[string, Partial<TranscriptScope>, string]>([
  ['in a running turn', { live: true }, 'Reset order · waiting for your answer'],
  [
    'with its request pending',
    { live: false, pendingToolIds: new Set(['q']) },
    'Reset order · waiting for your answer',
  ],
  // A killed or interrupted session: nothing waits for an answer any more, and nothing says it was stopped.
  ['in a turn that ended', { live: false }, 'Reset order · not answered'],
  ['in a turn that was cancelled', { live: false, cancelled: true }, 'Reset order · stopped, not answered'],
])('says how a question without an answer stands %s', (_when, scope, text) => {
  render(within(scope, <QuestionCard part={part(undefined, 'in_progress')} />));
  expect(screen.getAllByTestId('chat-ask-header')[0]!.textContent).toBe(text);
});

it('hides unrecognized raw replies', () => {
  render(<QuestionCard part={part('The user dismissed the question.')} />);
  expect(screen.getAllByTestId('chat-ask-header')[0]).toHaveTextContent('not answered');
  expect(screen.queryByTestId('chat-ask-reply')).toBeNull();
});

it.each([true, false])('recovers cached answers and skips (live=%s)', (live) => {
  const draw = (content: string) => within({ live }, <QuestionCard part={part({ content, askUserQuestion: [] })} />);
  const view = render(
    draw('The user answered: "Which window first?"="Try a custom window, please". Read the answers carefully.'),
  );
  expect(screen.getByTestId('chat-ask-answer')).toHaveTextContent('Try a custom window, please');
  expect(screen.queryByTestId('chat-ask-reply')).toBeNull();

  view.rerender(draw('User skipped the question'));
  expect(screen.getAllByTestId('chat-ask-header')[0]).toHaveTextContent('Skipped');
  expect(screen.queryByTestId('chat-ask-reply')).toBeNull();
});

it('prefers native result answers over input answers and recovered text', () => {
  const call = part({
    content: 'The user answered: "Which window first?"="Weekly".',
    askUserQuestion: [{ question: 'Which window first?', answer: ['Weekly'] }],
    answers: { 'Which window first?': 'Weekly, with a custom start' },
  });
  render(<QuestionCard part={{ ...call, args: { ...call.args, answers: { 'Which window first?': 'Daily' } } }} />);
  expect(screen.getByTestId('chat-ask-answer')).toHaveTextContent('Weekly, with a custom start');
});

it('shows a neutral status when a reply cannot be anchored', () => {
  render(<QuestionCard part={part('The user answered: "Unknown?"="Example".')} />);
  expect(screen.getAllByTestId('chat-ask-header')[0]).toHaveTextContent('Answered');
  expect(screen.queryByTestId('chat-ask-answer')).toBeNull();
  expect(screen.queryByText('Example', { exact: false })).toBeNull();
});

it.each([true, false])('renders the entire Other answer as one chip (live=%s)', (live) => {
  const call = part({
    content: 'The user answered: "Color?"="Blue, with a matte finish".',
    askUserQuestion: [
      { question: 'Color?', answer: ['Blue, with a matte finish'], choices: [], other: 'Blue, with a matte finish' },
    ],
  });
  const args = { questions: [{ question: 'Color?', multiSelect: true, options: [{ label: 'Blue' }] }] };
  render(within({ live }, <QuestionCard part={{ ...call, args }} />));
  expect(screen.getByTestId('chat-ask-answer')).toHaveTextContent('Written by you: Blue, with a matte finish');
});
