import { fireEvent, render, screen } from '@testing-library/react';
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
const answers = () => screen.getAllByTestId('chat-ask-answer');
const statuses = () => screen.queryAllByTestId('chat-ask-status').map((el) => el.textContent);

it.each([true, false])('records structured answers and the note (live=%s)', (live) => {
  const askUserQuestion = [
    { question: 'Which window first?', answer: ['Weekly', 'Daily'], notes: 'in that order' },
    { question: 'Ship today?', answer: ['Yes'] },
  ];
  render(within({ live }, <QuestionCard part={part({ content: '', askUserQuestion })} />));
  expect(screen.getByRole('region', { name: 'Answered: Which window first? · Ship today?' })).toBeVisible();
  expect(screen.getAllByTestId('chat-ask-header').map((el) => el.textContent)).toEqual([
    'Reset order · answered',
    'Question · answered',
  ]);
  expect(answers().map((el) => el.dataset.listed)).toEqual(['true', 'false', 'false']);
  expect(answers()[0]).toHaveTextContent('Weekly');
  expect(answers()[1]).toHaveTextContent('Written by you: Daily');
  expect(answers()[2]).toHaveTextContent('Written by you: Yes');
  expect(screen.getByTestId('chat-ask-answer-notes')).toHaveTextContent('Note: “in that order”');
  expect(screen.getByTestId('chat-ask-card')).toHaveAttribute('data-activity-id', 'q');
});

it('keeps the questionnaire frozen: every control disabled, nothing focusable, focus left alone', () => {
  const before = document.activeElement;
  const call = part({ content: '', askUserQuestion: [{ question: 'Which window first?', answer: ['Weekly'] }] });
  const args = { questions: [{ question: 'Which window first?', options: [{ label: 'Weekly' }] }] };
  render(<QuestionCard part={{ ...call, args }} />);
  const card = screen.getByTestId('chat-ask-card');
  expect(document.activeElement).toBe(before);
  const controls = card.querySelectorAll('input');
  expect(controls.length).toBeGreaterThan(0);
  controls.forEach((input) => expect(input).toBeDisabled());
  expect(card.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')).toHaveLength(0);
  expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
  // With one question there is nothing to page through.
  expect(screen.queryByTestId('chat-ask-pager')).toBeNull();
  expect(screen.queryByTestId('chat-ask-progress')).toBeNull();
});

it('with several questions, only the pager takes focus: every question control stays disabled', () => {
  const askUserQuestion = [{ question: 'Which window first?', answer: ['Weekly'] }];
  render(<QuestionCard part={part({ content: '', askUserQuestion })} />);
  const card = screen.getByTestId('chat-ask-card');
  card.querySelectorAll('input').forEach((input) => expect(input).toBeDisabled());
  expect([...card.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')]).toEqual([
    screen.getByRole('button', { name: 'Back to the previous question' }),
    screen.getByRole('button', { name: 'Next question' }),
  ]);
});

it('is a full-width card in the transcript column, not a bubble', () => {
  render(<QuestionCard part={part({ content: '', askUserQuestion: [] })} />);
  const card = screen.getByTestId('chat-ask-card');
  expect(card).toHaveClass('w-full');
  expect(card.className).not.toMatch(/justify-end|ml-auto|max-w-|bubble/);
  expect(card.closest('[data-slot=bubble]')).toBeNull();
});

it('shows every option, with only the chosen ones checked, in a multi-select', () => {
  const args = {
    questions: [{ question: 'Tags?', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] }],
  };
  const call = part({ content: '', askUserQuestion: [{ question: 'Tags?', answer: ['a', 'c'], choices: ['a', 'c'] }] });
  render(<QuestionCard part={{ ...call, args }} />);
  expect(
    screen.getAllByRole('checkbox').map((box) => [(box as HTMLInputElement).value, (box as HTMLInputElement).checked]),
  ).toEqual([
    ['a', true],
    ['b', false],
    ['c', true],
  ]);
  expect(screen.getAllByTestId('chat-ask-option')).toHaveLength(1);
  expect(screen.getByText('b')).toHaveClass('text-muted-foreground');
  for (const row of screen.getAllByTestId('chat-ask-answer')) {
    expect(row).toHaveClass(
      'data-disabled:data-checked:border-muted-foreground/45',
      'data-disabled:data-checked:bg-muted',
    );
    expect(row.querySelector('[data-slot="questionnaire-choice-indicator"]')).toHaveClass(
      'group-[[data-disabled][data-checked]]/questionnaire-choice:bg-muted-foreground',
    );
  }
});

it.each([
  ['the first', { question: 'Which window first?', answer: ['Weekly'] }, 'Ship today?'],
  ['the second', { question: 'Ship today?', answer: ['Yes'] }, 'Which window first?'],
])('keeps the question left open when only %s was answered', (_which, entry, left) => {
  render(<QuestionCard part={part({ content: '', askUserQuestion: [entry] })} />);
  if (left === 'Ship today?') fireEvent.click(screen.getByTestId('chat-ask-next'));
  expect(screen.getByText(left)).toBeVisible();
  expect(screen.getByRole('group', { name: left })).toHaveTextContent('Not answered');
  expect(statuses()).toEqual(['Not answered']);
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
  ['in a running turn', { live: true }, 'Waiting for your answer'],
  ['with its request pending', { live: false, pendingToolIds: new Set(['q']) }, 'Waiting for your answer'],
  // A killed or interrupted session: nothing waits for an answer any more, and nothing says it was stopped.
  ['in a turn that ended', { live: false }, 'Interrupted, not answered'],
  ['in a turn that was cancelled', { live: false, cancelled: true }, 'Stopped, not answered'],
])('says how a question without an answer stands %s', (_when, scope, text) => {
  render(within(scope, <QuestionCard part={part(undefined, 'in_progress')} />));
  expect(statuses()).toEqual([text, text]);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName(`${text}: Which window first? · Ship today?`);
});

it('hides unrecognized raw replies, which record no answer', () => {
  render(<QuestionCard part={part('The user dismissed the question.')} />);
  expect(statuses()).toEqual(['Answer not recorded', 'Answer not recorded']);
  expect(screen.queryByText('The user dismissed the question.')).toBeNull();
});

it.each([true, false])('recovers answers from the reply text and shows a skip (live=%s)', (live) => {
  const draw = (content: string) => within({ live }, <QuestionCard part={part({ content, askUserQuestion: [] })} />);
  const view = render(
    draw('The user answered: "Which window first?"="Try a custom window, please". Read the answers carefully.'),
  );
  expect(screen.getByTestId('chat-ask-answer')).toHaveTextContent('Try a custom window, please');

  view.rerender(draw('User skipped the question'));
  expect(statuses()).toEqual(['Skipped', 'Skipped']);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName('Skipped: Which window first? · Ship today?');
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

it('renders the entire Other answer as one chosen row (live and history)', () => {
  const call = part({
    content: 'The user answered: "Color?"="Blue, with a matte finish".',
    askUserQuestion: [
      { question: 'Color?', answer: ['Blue, with a matte finish'], choices: [], other: 'Blue, with a matte finish' },
    ],
  });
  const args = { questions: [{ question: 'Color?', multiSelect: true, options: [{ label: 'Blue' }] }] };
  render(<QuestionCard part={{ ...call, args }} />);
  expect(screen.getByTestId('chat-ask-answer')).toHaveTextContent('Written by you: Blue, with a matte finish');
  expect(screen.getByRole('checkbox', { name: /Blue$/ })).not.toBeChecked();
});

it('shows an interrupted result without recovering answer text', () => {
  const result = 'The user answered: "Which window first?"="Fictional interrupted reply".';
  render(<QuestionCard part={{ ...part(result, 'failed'), isError: true }} />);
  expect(statuses()).toEqual(['Interrupted, not answered', 'Interrupted, not answered']);
  expect(screen.queryByText('Your answer')).toBeNull();
});
