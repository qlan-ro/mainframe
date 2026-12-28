import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { describeGate, RequestGroupBody } from './RequestToastBody';
import { requestSummary, type RequestKind } from './request-model';

const question = { question: 'Which environment?', options: [{ label: 'Prod' }] };

function gate(...questions: object[]) {
  const request = {
    requestId: 'r',
    toolName: 'AskUserQuestion',
    toolUseId: 't',
    input: { questions },
    suggestions: [],
  };
  const reply = vi.fn();
  return { reply, ...describeGate({ requestId: 'r', askedAt: 0, options: [], request }, reply, 'chat-1') };
}

it.each([
  ['Codex', 'id', { ...question, id: 'env' }, 'env'],
  ['Claude', 'text', question, 'Which environment?'],
])('answers a %s question under its %s', (_provider, _field, asked, key) => {
  const { actions, reply } = gate(asked);
  void actions[0]!.run();
  expect(reply.mock.calls[0]![0]).toMatchObject({
    updatedInput: { answers: { [key]: 'Prod' } },
    questionAnswers: { [key]: { options: ['Prod'] } },
  });
});

it.each([
  ['one single-select question', [question], ['Prod', 'Open session']],
  ['a multi-select question', [{ ...question, multiSelect: true }], ['Open session']],
  ['two questions', [question, question], ['Open session']],
  ['a question without choices', [{ ...question, options: [] }], ['Open session']],
])('offers %s these actions: %j', (_name, questions, labels) => {
  expect(gate(...questions).actions.map((action) => action.label)).toEqual(labels);
});

const TOOL_OPTIONS = [
  { optionId: 'once', kind: 'allow_once' as const, name: 'Allow once' },
  { optionId: 'always', kind: 'allow_always' as const, name: 'Always allow' },
  { optionId: 'no', kind: 'reject_once' as const, name: 'Reject' },
];

it.each([
  ['the whole request', { command: 'ls' }, ['*Allow once', 'Always allow', 'Reject', 'Open session']],
  ['part of the request', { command: 'ls\nrm -rf build' }, ['*Open session', 'Reject']],
])('showing %s, it leads with %j', (_shown, input, labels) => {
  const request = { requestId: 'r', toolName: 'Bash', toolUseId: 't', input, suggestions: [] };
  const entry = { requestId: 'r', askedAt: 0, options: TOOL_OPTIONS, request };
  const { actions } = describeGate(entry, vi.fn(), 'chat-1');
  expect(actions.map(({ main, label }) => (main ? `*${label}` : label))).toEqual(labels);
});

it('tells apart two files that differ by a space', () => {
  const input = { file_path: '/repo/ a.ts' };
  const request = { requestId: 'r', toolName: 'Read', toolUseId: 't', input, suggestions: [] };
  const entry = { requestId: 'r', askedAt: 0, options: TOOL_OPTIONS, request };
  expect(describeGate(entry, vi.fn(), 'chat-1').description).toBe('Read · /repo/⟨space⟩a.ts');
});

it('names what a group holds by kind', () => {
  expect(requestSummary(['question', 'tool', 'tool', 'plan'])).toBe('2 tool requests, 1 question, 1 plan');
});

it('calls each waiting request what the sidebar calls it', () => {
  const waiting = (asks: RequestKind, title: string) => {
    const kind = asks === 'worktree' ? ('worktree' as const) : ('gate' as const);
    return { key: asks, asks, title, kind, chatId: asks, session: asks, time: 0, description: '', actions: [] };
  };
  const [current, ...requests] = [
    waiting('tool', 'Tool request'),
    waiting('tool', 'Tool request'),
    waiting('question', 'User question'),
    waiting('plan', 'Plan approval'),
    waiting('worktree', 'New worktree'),
  ];
  render(<RequestGroupBody current={current!} requests={requests} expanded toggle={vi.fn()} select={vi.fn()} />);
  const words = requests.map(
    ({ key }) => screen.getByTestId(`request-toast-pick-${key}`).lastElementChild?.textContent,
  );
  expect(words).toEqual(['Permission', 'Question', 'Plan', 'New worktree']);
});
