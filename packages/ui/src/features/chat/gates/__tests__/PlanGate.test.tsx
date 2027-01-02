/** The plan gate: the mode it runs in, the answers it sends, and the question before Unattended (C13). */
import { expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import type { AdapterInfo, ExecutionMode } from '@qlan-ro/mainframe-types';
import { seedAdapters } from '@/store/adapters';
import { planTitle } from '../PlanGate';
import { arm, click, gate, reply, show } from './gate-fixture';

type Capabilities = AdapterInfo['capabilities'];

const input = { plan: '1. First step\n2. Second step' };
const ids = { requestId: 'r1', toolUseId: 'tu-r1', toolName: 'ExitPlanMode' };
const approval = { ...ids, behavior: 'allow', updatedInput: input };

let chats = 0;
function showPlan(mode?: ExecutionMode, capabilities: Capabilities = { planMode: true, autoMode: true }) {
  seedAdapters([{ id: 'claude', name: 'Claude', description: '', installed: true, models: [], capabilities }]);
  // A new chat each time: one that said yes to Unattended is not asked again.
  show(gate(input, { toolName: 'ExitPlanMode', mode, chatId: `chat-${chats++}` }));
}

const modes = () => within(screen.getByRole('group', { name: 'Run the plan in' })).getAllByRole('button');
const pressed = () => modes().flatMap((b) => (b.getAttribute('aria-pressed') === 'true' ? [b.textContent] : []));
const feedback = () => screen.queryByTestId('chat-plan-feedback-input');

it.each<[string, ExecutionMode | undefined, string[], object]>([
  ['as it stands', undefined, [], { executionMode: 'default' }],
  ['in another mode', undefined, ['chat-plan-execmode-auto'], { executionMode: 'auto' }],
  ['with a clear context', undefined, ['chat-plan-clear-context'], { executionMode: 'default', clearContext: true }],
  ['in a chat that already runs unattended, unasked', 'yolo', [], { executionMode: 'yolo' }],
])('approves the plan %s', (_how, composerMode, choices, choice) => {
  showPlan(composerMode);
  expect(screen.getByText('Ready to implement')).toBeInTheDocument();
  expect(screen.getByText(/First step/)).toBeInTheDocument();
  expect(screen.getByText(/Second step/)).toBeInTheDocument();

  choices.forEach(click);
  click('chat-plan-approve');

  expect(reply.mock.calls).toStrictEqual([[{ ...approval, ...choice }]]);
  // The queue takes the card away, not the card itself.
  expect(screen.getByTestId('chat-plan-approve')).toBeInTheDocument();
});

it.each<[ExecutionMode | undefined, Capabilities, string[], string]>([
  [undefined, { planMode: true }, ['Interactive', 'Auto-Edits', 'Unattended'], 'Interactive'],
  ['acceptEdits', { planMode: true }, ['Interactive', 'Auto-Edits', 'Unattended'], 'Auto-Edits'],
  ['auto', { planMode: true }, ['Interactive', 'Auto-Edits', 'Unattended'], 'Interactive'],
  ['auto', { planMode: true, autoMode: true }, ['Interactive', 'Auto-Edits', 'Auto', 'Unattended'], 'Auto'],
])('from composer mode %s, with adapter %o, offers %j and preselects %s', (mode, capabilities, names, preselected) => {
  showPlan(mode, capabilities);

  expect(modes().map((button) => button.textContent)).toEqual(names);
  expect(pressed()).toEqual([preselected]);
});

it('follows the composer’s mode until one is picked on the card', () => {
  const plan = (mode: ExecutionMode) => gate(input, { toolName: 'ExitPlanMode', mode, chatId: 'follow' });
  const { next } = show(plan('default'));
  next(plan('acceptEdits'));
  expect(pressed()).toEqual(['Auto-Edits']);

  fireEvent.click(screen.getByTestId('chat-plan-execmode-default'));
  next(plan('yolo'));
  expect(pressed()).toEqual(['Interactive']);
});

it('moves the selection, and inks the two modes that stop asking as a warning', () => {
  showPlan();
  const inks = modes().map((button) => {
    fireEvent.click(button);
    expect(pressed()).toEqual([button.textContent]);
    return button.classList.contains('text-warning');
  });

  expect(inks).toEqual([false, false, true, true]);
});

it('asks before Unattended: No approves nothing and goes back to Approve, Yes approves', async () => {
  showPlan();
  click('chat-plan-execmode-yolo');
  click('chat-plan-approve');
  click('composer-unattended-confirm-cancel');
  await vi.waitFor(() => expect(screen.getByTestId('chat-plan-approve')).toHaveFocus());
  expect(reply).not.toHaveBeenCalled();

  click('chat-plan-approve');
  expect(reply).not.toHaveBeenCalled();
  click('composer-unattended-confirm-confirm');
  expect(reply.mock.calls).toStrictEqual([[{ ...approval, executionMode: 'yolo' }]]);
});

it('keeps planning with the trimmed feedback, once there is some', () => {
  showPlan();
  expect(feedback()).toBeNull();
  click('chat-plan-keep-planning');
  expect(feedback()).toBeInTheDocument();
  expect(screen.queryByTestId('chat-plan-approve')).toBeNull();

  click('chat-plan-revise-cancel');
  expect(feedback()).toBeNull();
  expect(screen.getByTestId('chat-plan-approve')).toBeInTheDocument();
  expect(reply).not.toHaveBeenCalled();

  click('chat-plan-keep-planning');
  expect(screen.getByTestId('chat-plan-send-feedback')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(feedback()!, { target: { value: '  please revise  ' } });
  click('chat-plan-send-feedback');
  expect(reply.mock.calls).toStrictEqual([[{ ...ids, behavior: 'deny', message: 'please revise' }]]);
});

it('keeps its answers, and the feedback that takes their place, pinned over a long plan', () => {
  showPlan();
  const pinned = '[@container_(min-height:26rem)]:sticky';
  expect(screen.getByTestId('chat-plan-approve').closest('[data-gate-actions]')).toHaveClass(pinned);
  click('chat-plan-keep-planning');
  expect(feedback()!.parentElement).toHaveClass(pinned);
});

it('rejects the plan at once, with no message', () => {
  showPlan();

  click('chat-plan-reject');

  expect(reply.mock.calls).toStrictEqual([[{ ...ids, behavior: 'deny' }]]);
  expect(feedback()).toBeNull();
});

it('keeps the feedback and the choices when the connection drops and the daemon asks again', () => {
  const front = gate(input, { toolName: 'ExitPlanMode', chatId: 'dropped' });
  const { next } = show(front);
  click('chat-plan-execmode-acceptEdits');
  click('chat-plan-clear-context');
  click('chat-plan-keep-planning');
  fireEvent.change(feedback()!, { target: { value: 'Split step 2' } });
  next(undefined);
  expect(feedback()).toBeNull();
  next(front);
  arm();

  expect(feedback()).toHaveValue('Split step 2');
  click('chat-plan-revise-cancel');
  click('chat-plan-approve');
  expect(reply.mock.calls).toStrictEqual([[{ ...approval, executionMode: 'acceptEdits', clearContext: true }]]);

  next(undefined);
  next(gate({ plan: 'Another plan' }, { toolName: 'ExitPlanMode', chatId: 'dropped' }));
  arm();
  click('chat-plan-keep-planning');
  expect(feedback()).toHaveValue('');
});

it('keeps the feedback when a restart asks about the same plan under a new request id', () => {
  const asked = (id: string, extra: object) => {
    const front = gate({ ...input, ...extra }, { id, toolName: 'ExitPlanMode', chatId: 'restarted' });
    front.entry.request.toolUseId = 'the-plan';
    return front;
  };
  const { next } = show(asked('live', { planFilePath: '/tmp/plan.md' }));
  click('chat-plan-keep-planning');
  fireEvent.change(feedback()!, { target: { value: 'Split step 2' } });
  next(asked('restored', {}));
  arm();
  expect(feedback()).toHaveValue('Split step 2');
});

it.each([
  ['# Quota\n\nSteps', 'Quota', '\nSteps'],
  ['Intro\n\n```sh\n# not this\n```\n# Quota\nSteps', 'Quota', 'Intro\n\n```sh\n# not this\n```\n# Quota\nSteps'],
  ['## Only a section', undefined, '## Only a section'],
])('names the plan by its first heading, and drops only one that opens it', (plan, title, body) => {
  expect(planTitle(plan)).toEqual(title ? { title, body } : { body });
});
