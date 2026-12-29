/** The editor shell, driven through the nav and data stores and judged by what it sends to the gateway. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { requestConfirm } from '@/lib/confirm-bridge';
import { ApiRequestError } from '@/lib/api/http';
import { mfToast } from '@/lib/toast';
import type { AutomationStep } from '../../contract';

import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';

import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
const active = vi.hoisted(() => ({ projectId: undefined as string | undefined }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active }));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { BETA, CATALOG, open } from './editor-harness';
const NOTIFY: AutomationStep = { id: 'n1', kind: 'notify', message: ['hi'] };
const agent = (id: string, patch: Partial<Extract<AutomationStep, { kind: 'ask_agent' }>> = {}): AutomationStep => ({
  id,
  kind: 'ask_agent',
  prompt: ['hi'],
  ...patch,
});
const COMMAND: AutomationStep = {
  id: 'c1',
  kind: 'run_action',
  actionId: 'run_command',
  params: { script: ['pnpm test'], runIn: ['project root'] },
};
const read = (path: string): AutomationStep => ({
  id: 'f1',
  kind: 'run_action',
  actionId: 'files.read',
  params: { path: [path] },
});
const inBranches = (then: AutomationStep[], otherwise: AutomationStep[] = []): AutomationStep => ({
  id: 'if1',
  kind: 'if',
  match: 'all',
  conditions: [{ token: { stepId: 'builtin', output: 'today' }, comparator: 'is', value: '2026-12-24' }],
  then,
  otherwise,
});
/** A step that produces a list, and a Repeat over it. */
const repeatOverList = (...steps: AutomationStep[]): AutomationStep[] => [
  { id: 'src', kind: 'run_action', actionId: 'list_items', params: {}, outputName: 'items' },
  { id: 'each', kind: 'repeat', items: { stepId: 'src', output: 'items' }, steps },
];
const save = () => screen.getByTestId('automations-editor-save');
const issues = () => screen.getByTestId('automations-editor-issues');

async function saveAndClose() {
  await userEvent.click(save());
  await waitFor(() => expect(useAutomationsNav.getState().editorTarget).toBeNull());
}

beforeEach(() => {
  vi.mocked(requestConfirm).mockReset();
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, editorDirty: false });
  useAutomationsStore.setState({ catalog: CATALOG, scopeProjectId: null });
});

it('a new automation opens ready to write in, complains only once it is written in, and is named by the request', async () => {
  const sent = open(undefined, { projects: [BETA] });
  expect(screen.queryByTestId('automations-editor-name')).toBeNull();
  expect(save()).toHaveTextContent('Create');
  expect(save()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByText('Write what the agent should do.')).toBeNull();
  expect(screen.queryByText(/to fix/)).toBeNull();

  await userEvent.keyboard('Read the release notes. List what breaks.');
  expect(screen.getByText('Looks good · ready to create')).toBeInTheDocument();
  await click('automations-recipe-root-add');
  await click('automations-recipe-root-add-verb-notify');
  expect(screen.getByText('1 to fix')).toBeInTheDocument();
  await userEvent.keyboard('Ready');

  await saveAndClose();
  expect(sent).toMatchObject([
    {
      name: 'Read the release notes',
      scope: 'project',
      projectId: 'beta',
      definition: {
        triggers: [{ schedule: { type: 'daily', at: '09:00' } }],
        steps: [{ kind: 'ask_agent' }, { kind: 'notify' }],
      },
    },
  ]);
});

it('starts a new automation in the active project, not the first one', () => {
  active.projectId = 'beta';
  open();
  active.projectId = undefined;
  expect(screen.getByTestId('automations-editor-project')).toHaveTextContent('Beta');
});

it('opens an existing automation in its own project and stamps that project on every agent step', async () => {
  const sent = open([
    agent('a1', { projectId: 'stale' }),
    inBranches([agent('a2')], [agent('a3')]),
    ...repeatOverList(agent('a4'), NOTIFY),
  ]);
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup');
  expect(screen.getByTestId('automations-editor-project')).toHaveTextContent('Beta');
  expect(save()).toHaveTextContent('Save');
  expect(screen.getByText('Looks good · ready to save')).toBeInTheDocument();

  await saveAndClose();
  expect(sent).toMatchObject([{ scope: 'project', projectId: 'beta' }]);
  const stamped = (id: string, outputName: string) => agent(id, { projectId: 'beta', outputName });
  expect(sent[0]!.definition.steps).toEqual([
    stamped('a1', 'agent_result'),
    inBranches([stamped('a2', 'agent_result_2')], [stamped('a3', 'agent_result_3')]),
    ...repeatOverList(stamped('a4', 'agent_result_4'), NOTIFY),
  ]);
});

it.each([
  ['another project', 'alpha', { scope: 'project', projectId: 'alpha' }],
  ['"All projects"', 'all', { scope: 'global', projectId: null }],
])('picking %s changes where it is saved', async (_name, chip, target) => {
  const sent = open([NOTIFY]);
  await click(`automations-editor-project-${chip}`);
  await saveAndClose();
  expect(sent).toMatchObject([target]);
});

const AGENT_OR_COMMAND = 'An agent or command step needs a project';
it.each([
  ['an agent step', AGENT_OR_COMMAND, [agent('a1')]],
  ['an agent step in an If branch', AGENT_OR_COMMAND, [inBranches([agent('a1')])]],
  ['an agent step in a Repeat', AGENT_OR_COMMAND, repeatOverList(agent('a1'))],
  ['a command step', AGENT_OR_COMMAND, [COMMAND]],
  ['a command step in a Retry', AGENT_OR_COMMAND, [{ id: 'r1', kind: 'retry', maxAttempts: 2, steps: [COMMAND] }]],
  [
    'a file step with a short path in an If branch',
    'A file step with a short path needs a project',
    [inBranches([read('notes/log.md')])],
  ],
] satisfies [string, string, AutomationStep[]][])(
  '%s cannot be saved without a project',
  async (_name, issue, steps) => {
    open(steps);
    expect(save()).not.toHaveAttribute('aria-disabled');
    await click('automations-editor-project-all');
    expect(issues()).toHaveTextContent(issue);
    expect(save()).toHaveAttribute('aria-disabled', 'true');
  },
);

it.each(['/srv/log.md', '~/log.md', '$today/log.md'])('a file step at %s can be saved without a project', (path) => {
  open([read(path)], { projectId: null });
  expect(save()).not.toHaveAttribute('aria-disabled');
});

it('a global automation with a command step can be moved into the only project there is', async () => {
  const sent = open([COMMAND], { projects: [BETA], projectId: null });
  expect(save()).toHaveAttribute('aria-disabled', 'true');
  await click('automations-editor-project-beta');
  await saveAndClose();
  expect(sent).toMatchObject([{ scope: 'project', projectId: 'beta' }]);
});

// The engine leaves an unresolved `$name` as typed, so `cd $HOME && pnpm build` must stay saveable.
it('warns about a $name no step defines without blocking Save, and stops once it is fixed', async () => {
  open([{ ...NOTIFY, message: ['Ship $nope'] }]);
  const warning = 'This step uses $nope, but no earlier step defines it.';
  expect(screen.getByTestId('automations-step-n1')).toHaveTextContent(warning);
  expect(save()).not.toHaveAttribute('aria-disabled');

  await click('automations-step-setup-n1');
  await userEvent.clear(screen.getByTestId('automations-step-config-n1-message'));
  await userEvent.type(screen.getByTestId('automations-step-config-n1-message'), 'Ship it');
  expect(screen.getByTestId('automations-step-n1')).not.toHaveTextContent(warning);
});

it('renaming a value rewrites the later steps that use it, but not a longer lookalike', async () => {
  open([
    { id: 'v1', kind: 'set_variable', name: 'headline', value: ['Release day'] },
    { ...NOTIFY, message: ['Ship $headline, not $headliner'] },
  ]);
  await click('automations-step-setup-v1');
  await userEvent.clear(screen.getByTestId('automations-step-config-v1-name'));
  await userEvent.keyboard('title{Enter}');

  await click('automations-step-setup-n1');
  expect(screen.getByTestId('automations-step-config-n1-message')).toHaveValue('Ship $title, not $headliner');
  expect(screen.getByText('This step uses $headliner, but no earlier step defines it.')).toBeInTheDocument();
  expect(issues()).toHaveTextContent(/^Notify me$/);
});

// The editor shows `$name` text, but a saved ref addresses its step: as a bare name it would rebind when a producer moves.
it('a reference still points at its own step after another producer is dragged above it', async () => {
  const reader: AutomationStep = {
    ...NOTIFY,
    message: ['Ship ', { token: { stepId: 'a1', output: 'result' } }],
  };
  const sent = open([agent('a1'), { ...NOTIFY, id: 'n0' }, agent('a2'), reader]);

  const dataTransfer = { dropEffect: '' } as unknown as DataTransfer;
  fireEvent.dragStart(screen.getByTestId('automations-step-setup-a2'), { dataTransfer });
  fireEvent.dragOver(screen.getByTestId('automations-step-a1'), { dataTransfer });
  fireEvent.drop(screen.getByTestId('automations-step-a1'), { dataTransfer });
  await saveAndClose();

  expect(sent[0]!.definition.steps).toMatchObject([
    { id: 'a2', outputName: 'agent_result_2' },
    { id: 'a1', outputName: 'agent_result' },
    { id: 'n0' },
    reader,
  ]);
});

it.each([
  ['on the step it names', 'n1', 'automations-step-n1'],
  ['in the footer when it names none', null, 'automations-editor-issues'],
])("shows the daemon's rejection %s, and blocks Save until the next edit", async (_name, stepId, place) => {
  const message = 'Choose an action for this step.';
  open([NOTIFY], { rejection: new ApiRequestError('nope', [{ stepId, message }]) });
  await userEvent.click(save());
  await waitFor(() => expect(screen.getByTestId(place)).toHaveTextContent(message));
  expect(save()).toHaveAttribute('aria-disabled', 'true');

  await userEvent.type(screen.getByTestId('automations-editor-name'), '!');
  expect(screen.getByTestId(place)).not.toHaveTextContent(message);
  expect(save()).not.toHaveAttribute('aria-disabled');
});

it.each([
  ['a rejection with no details', new ApiRequestError('Automation is not valid'), 'Automation is not valid'],
  ['a network failure', new Error('Failed to fetch'), 'Failed to fetch'],
  ['a rejection that is not an Error', 'boom', undefined],
])('%s is only a toast: it says nothing about the draft, so Save stays', async (_name, rejection, description) => {
  open([NOTIFY], { rejection });
  const before = issues().textContent;
  await userEvent.click(save());
  await waitFor(() => expect(save()).not.toHaveAttribute('aria-disabled'));
  expect(mfToast.error).toHaveBeenLastCalledWith('Couldn’t save the automation', { description });
  expect(issues().textContent).toBe(before);
});

it('a one-off is ready with the date it starts with, and cannot be created with an empty one', async () => {
  const sent = open();
  await userEvent.keyboard('Tidy up');
  await userEvent.click(screen.getByRole('button', { name: 'Remove trigger' }));
  await click('automations-when-add');
  await click('automations-when-add-once');
  const date = screen.getByLabelText<HTMLInputElement>('Date and time');
  const at = date.value;
  await waitFor(() => expect(save()).not.toHaveAttribute('aria-disabled'));
  fireEvent.change(date, { target: { value: '2000-01-01T09:00' } });
  await waitFor(() => expect(screen.getByText(/This time has passed/)).toBeInTheDocument());
  expect(save()).toHaveAttribute('aria-disabled', 'true');

  fireEvent.change(date, { target: { value: '' } });
  expect(screen.getByText('Pick a date and time for the one-off run.')).toBeInTheDocument();
  expect(save()).toHaveAttribute('aria-disabled', 'true');

  fireEvent.change(date, { target: { value: at } });
  await saveAndClose();
  expect(sent[0]!.definition.triggers).toMatchObject([{ schedule: { type: 'once', at } }]);
});

it('opens a failed step inside a branch and clears the reason when the message changes', async () => {
  open([inBranches([NOTIFY])], {
    failure: { key: 'step:n1', failure: { reason: 'The message was too long.', at: Date.now() } },
  });
  const field = await screen.findByTestId('automations-step-config-n1-message');
  expect(screen.getByRole('alert')).toHaveTextContent(/^Failed today at .+\. The message was too long\.$/);
  await userEvent.type(field, '!');
  expect(screen.queryByText(/The message was too long/)).toBeNull();
});
