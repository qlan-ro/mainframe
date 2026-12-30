import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { describeGate } from './describe-gate';
import { RequestGroupBody, RequestToastBody } from './RequestToastBody';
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

it.each([
  ['a command', { command: 'pnpm test' }, 'pnpm test', undefined, true],
  ['its note', { command: 'pnpm test', description: 'Run it' }, 'pnpm test', 'The agent’s note: Run it', true],
  [
    '14 lines',
    { command: Array(14).fill('ls').join('\n') },
    'ls …',
    'This command has 14 lines. Open the session to read it all.',
    false,
  ],
  [
    'one more setting',
    { command: 'ls', run_in_background: true },
    'ls',
    'Open the session for the rest of the request.',
    false,
  ],
])('shows %s, and allows it only when all of it is there', (_what, input, text, note, allows) => {
  const request = { requestId: 'r', toolName: 'Bash', toolUseId: 't', input, suggestions: [] };
  const { command, actions } = describeGate(
    { requestId: 'r', askedAt: 0, options: TOOL_OPTIONS, request },
    vi.fn(),
    'c',
  );
  expect(command).toMatchObject({ text });
  expect(command?.note || undefined).toBe(note);
  expect(actions.some(({ label }) => label === 'Allow once')).toBe(allows);
});

it.each([
  [
    'a tool that is no shell',
    'mcp__prod-ssh__exec',
    { command: 'rm -rf build' },
    ['mcp__prod-ssh__exec', 'rm -rf build'],
  ],
  [
    'a command with an address',
    'Bash',
    { command: 'deploy', url: 'https://prod.example' },
    ['deploy', 'https://prod.example'],
  ],
])('names all that is allowed for %s', (_what, toolName, input, parts) => {
  const request = { requestId: 'r', toolName, toolUseId: 't', input, suggestions: [] };
  const entry = { requestId: 'r', askedAt: 0, options: TOOL_OPTIONS, request };
  const toast = {
    ...describeGate(entry, vi.fn(), 'c'),
    key: 'r',
    kind: 'gate' as const,
    chatId: 'c',
    session: 's',
    time: 0,
  };
  const { container } = render(<RequestToastBody request={toast} />);
  expect(screen.getByRole('button', { name: 'Allow once' })).toBeVisible();
  for (const part of parts) expect(container).toHaveTextContent(part);
});

it('offers no answer to another tool while its description is out of sight', () => {
  const input = { command: 'restart', description: 'All production servers' };
  const request = { requestId: 'r', toolName: 'mcp__ops__run', toolUseId: 't', input, suggestions: [] };
  const { actions } = describeGate({ requestId: 'r', askedAt: 0, options: TOOL_OPTIONS, request }, vi.fn(), 'c');
  expect(actions.map(({ label }) => label)).toEqual(['Open session', 'Reject']);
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
