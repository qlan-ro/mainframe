/**
 * The frozen record rebuilt from history alone (todo #444): the call's input
 * holds the questions, and the answers come from the best source left.
 */
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatGateMount } from '../../../gates/ChatGateMount';
import type { PendingGate } from '../../../gates/use-gate-queue';
import type { ToolPart } from '../../../view-model/turn/types';
import { TranscriptScopeProvider } from '../../../messages/turn/transcript-scope';
import { QuestionCard } from '../QuestionCard';

const queue = vi.hoisted(() => ({ front: undefined as PendingGate | undefined }));
vi.mock('../../../gates/use-gate-queue', () => ({
  useGateQueue: () => ({ front: queue.front, more: 0, waitingCalls: new Set() }),
}));
afterEach(() => {
  queue.front = undefined;
});
vi.mock('../../../gates/DelegatedGateProbes', () => ({ DelegatedGateProbes: () => null }));

const questions = [
  { question: 'Format?', header: 'Export', options: [{ label: 'MP4' }, { label: 'GIF' }] },
  { question: 'Tags?', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] },
];
const call = (result: unknown, isError?: boolean) =>
  ({
    type: 'tool-call',
    toolCallId: 'toolu_1',
    toolName: 'AskUserQuestion',
    args: { questions },
    result,
    isError,
    status: { type: 'complete' },
    providerMetadata: { mainframe: { acpStatus: 'completed' } },
  }) as unknown as ToolPart;
const REPLY = 'The user answered: "Format?"="GIF" notes: loop it, "Tags?"="b, a, matte". Read the answers carefully.';
const checked = () =>
  Array.from(screen.getByTestId('chat-ask-card').querySelectorAll('input'), (input) =>
    input.checked ? [input.value] : [],
  ).flat();

it('uses the saved answers first: choices, the typed answer and the note', () => {
  // The daemon's `claude-question-answers/<toolUseId>.json`, decoded onto the result.
  const askUserQuestion = [
    { question: 'Format?', answer: ['GIF'], choices: ['GIF'], notes: 'loop it' },
    { question: 'Tags?', answer: ['b', 'a, matte'], choices: ['b'], other: 'a, matte' },
  ];
  render(<QuestionCard part={call({ content: REPLY, askUserQuestion })} />);
  expect(checked()).toEqual(['GIF', 'b', '__own_answer__']);
  expect(screen.getAllByTestId('chat-ask-answer')[2]).toHaveTextContent('Written by you: a, matte');
  expect(screen.getByTestId('chat-ask-answer-notes')).toHaveTextContent('Note: “loop it”');
});

it('without the saved answers, uses the CLI answer map: offered labels are chosen, the rest is typed', () => {
  // The daemon decodes the provider's `answers` map: labels only, no `choices`.
  const askUserQuestion = [
    { question: 'Format?', answer: ['GIF'] },
    { question: 'Tags?', answer: ['b', 'a, matte'] },
  ];
  render(<QuestionCard part={call({ content: REPLY, askUserQuestion })} />);
  expect(checked()).toEqual(['GIF', 'b', '__own_answer__']);
  expect(screen.getAllByTestId('chat-ask-answer')[2]).toHaveTextContent('Written by you: a, matte');
});

it('without either, parses the reply text', () => {
  const reply = 'The user answered: "Format?"="MP4", "Tags?"="a". Read the answers carefully.';
  render(<QuestionCard part={call(reply)} />);
  expect(checked()).toEqual(['MP4', 'a']);
  expect(screen.queryAllByTestId('chat-ask-status')).toHaveLength(0);
});

it('when nothing can be read from an answer reply, shows the questions with "Answer not recorded"', () => {
  render(<QuestionCard part={call('The user answered: "Unknown?"="Example".')} />);
  expect(screen.getAllByTestId('chat-ask-question-text').map((el) => el.textContent)).toEqual(['Format?', 'Tags?']);
  expect(screen.getAllByTestId('chat-ask-status').map((el) => el.textContent)).toEqual([
    'Answer not recorded',
    'Answer not recorded',
  ]);
  expect(screen.queryByText('Example', { exact: false })).toBeNull();
  expect(checked()).toEqual([]);
});

it('marks the one question left unanswered as "Not answered"', () => {
  const askUserQuestion = [{ question: 'Tags?', answer: ['a'], choices: ['a'] }];
  render(<QuestionCard part={call({ content: '', askUserQuestion })} />);
  expect(screen.getAllByTestId('chat-ask-status').map((el) => el.textContent)).toEqual(['Not answered']);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName('Answered: Format? · Tags?');
});

it('when a completed result is opaque and no answers were saved, says "Answer not recorded", not "Not answered"', () => {
  // No reply prefix, no saved answers, no answer map: nothing says the viewer skipped anything.
  render(<QuestionCard part={call({ content: 'Done.' })} />);
  expect(screen.getAllByTestId('chat-ask-status').map((el) => el.textContent)).toEqual([
    'Answer not recorded',
    'Answer not recorded',
  ]);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName('Answer not recorded: Format? · Tags?');
  expect(screen.queryByText('Done.', { exact: false })).toBeNull();
});

it('keeps "Not answered" for a refused question, whose result is an error', () => {
  render(<QuestionCard part={call('The user declined to answer.', true)} />);
  expect(screen.getAllByTestId('chat-ask-status').map((el) => el.textContent)).toEqual([
    'Not answered',
    'Not answered',
  ]);
});

describe('twin questions: two Codex ids, the same text', () => {
  const twins = [
    { id: 'deploy_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
    { id: 'test_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
  ];
  const twinCall = (result: unknown) => ({ ...call(result), args: { questions: twins } }) as unknown as ToolPart;
  const statuses = () => screen.queryAllByTestId('chat-ask-status').map((el) => el.textContent);

  it('draws each saved answer on the question with its id', () => {
    const askUserQuestion = [
      { question: 'Which environment?', questionId: 'deploy_env', answer: ['Prod'], choices: ['Prod'] },
      { question: 'Which environment?', questionId: 'test_env', answer: ['Staging'], choices: ['Staging'] },
    ];
    render(<QuestionCard part={twinCall({ content: '', askUserQuestion })} />);
    expect(checked()).toEqual(['Prod', 'Staging']);
    expect(statuses()).toEqual([]);
  });

  it('keeps the skipped twin "Not answered" and the answer on the other', () => {
    const askUserQuestion = [
      { question: 'Which environment?', questionId: 'test_env', answer: ['Prod'], choices: ['Prod'] },
    ];
    render(<QuestionCard part={twinCall({ content: '', askUserQuestion })} />);
    const [first, second] = screen.getAllByTestId('chat-ask-question');
    expect(first).toHaveTextContent('Not answered');
    expect(second!.querySelector<HTMLInputElement>('input[value="Prod"]')!.checked).toBe(true);
    expect(statuses()).toEqual(['Not answered']);
  });

  it('reads an answer map the record keeps by id', () => {
    render(<QuestionCard part={twinCall({ content: '', answers: { test_env: 'Staging' } })} />);
    const [first, second] = screen.getAllByTestId('chat-ask-question');
    expect(first).toHaveTextContent('Not answered');
    expect(second!.querySelector<HTMLInputElement>('input[value="Staging"]')!.checked).toBe(true);
  });
});

it('keeps an earlier answer on its own call when a later identical question is interrupted', () => {
  const resolved = call({
    content: 'The user answered: "Format?"="Use the compact preset". Read the answers carefully.',
    askUserQuestion: [
      { question: 'Format?', answer: ['Use the compact preset'], choices: [], other: 'Use the compact preset' },
    ],
  });
  const unresolved = {
    ...call(undefined),
    toolCallId: 'toolu_2',
    status: { type: 'running' } as const,
    providerMetadata: undefined,
  };
  render(
    <TranscriptScopeProvider value={{ rootThreadId: 'history', ancestors: [], pendingToolIds: new Set(), live: false }}>
      <QuestionCard part={resolved} />
      <QuestionCard part={unresolved} />
    </TranscriptScopeProvider>,
  );
  const [answered, interrupted] = screen.getAllByTestId('chat-ask-card');
  expect(answered).toHaveAccessibleName('Answered: Format? · Tags?');
  expect(within(answered!).getByTestId('chat-ask-answer')).toHaveTextContent('Written by you: Use the compact preset');
  expect(interrupted).toHaveAccessibleName('Interrupted, not answered: Format? · Tags?');
  expect(within(interrupted!).queryByTestId('chat-ask-answer')).toBeNull();
  for (const choice of within(interrupted!).getAllByRole('radio')) expect(choice).toBeDisabled();
});

it.each(['synthetic', 'unverified'])('does not attribute a %s reply to the user', (questionReplyOrigin) => {
  render(
    <QuestionCard
      part={call({
        content: JSON.stringify({ questionReplyOrigin }),
        answers: { 'Format?': 'Use the compact preset' },
        askUserQuestion: [
          { question: 'Format?', answer: ['Use the compact preset'], choices: [], other: 'Use the compact preset' },
        ],
      })}
    />,
  );
  expect(screen.queryByTestId('chat-ask-answer')).toBeNull();
});

it('routes a reissued question with a fresh request id to the questionnaire', () => {
  queue.front = {
    key: 'history:fresh',
    chatId: 'history',
    adapterId: 'claude',
    mode: undefined,
    from: null,
    reply: vi.fn(),
    entry: {
      requestId: 'fresh',
      askedAt: 0,
      options: [],
      request: {
        requestId: 'fresh',
        toolUseId: 'toolu_1',
        toolName: 'AskUserQuestion',
        input: { questions },
        suggestions: [],
      },
    },
  };
  render(<ChatGateMount />);
  expect(screen.getByTestId('chat-question-gate')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-permission-gate')).toBeNull();
});
