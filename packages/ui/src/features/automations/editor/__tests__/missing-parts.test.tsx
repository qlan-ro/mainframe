/** What keeps an unfinished automation from being saved, and the way from the list to the empty part. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { useProjects } from '@/features/sessions/use-projects';
import { ApiRequestError } from '@/lib/api/http';
import type { AutomationCreateInput, AutomationStep, AutomationSummary, AutomationTrigger } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../../data/gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import { AutomationEditor } from '../AutomationEditor';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ projectId: 'beta' }) }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), success: vi.fn() } }));

const notify = (id: string, message: string[] = ['hi']): AutomationStep => ({ id, kind: 'notify', message });
const NO_PROMPT: AutomationStep = { id: 'a1', kind: 'ask_agent', prompt: [] };
const NO_CONDITION: AutomationStep = {
  id: 'if1',
  kind: 'if',
  match: 'all',
  conditions: [],
  then: [notify('n1')],
  otherwise: [],
};
const HTTP: AutomationStep = { id: 'h1', kind: 'run_action', actionId: 'http.request', params: {} };
const HOOK: AutomationTrigger = { id: 'w1', kind: 'webhook', hookId: 'hook-1' };
const ONCE: AutomationTrigger = { id: 's1', kind: 'schedule', schedule: { type: 'once', at: '' }, onMissed: 'skip' };

/** Opens the editor on a definition: one that is saved already, or a draft for a new automation. */
function open(
  mode: 'new' | 'edit',
  steps: AutomationStep[],
  { triggers = [] as AutomationTrigger[], gateway = {} as Partial<AutomationsGateway> } = {},
) {
  vi.mocked(useProjects).mockReturnValue({ projects: [{ id: 'beta', name: 'Beta' }] } as never);
  const input: AutomationCreateInput = {
    name: 'Mine',
    scope: 'project',
    projectId: 'beta',
    definition: { triggers, steps },
  };
  const saved = { ...input, id: 'auto-1', enabled: true, createdAt: 0, updatedAt: 0 } as AutomationSummary;
  const sent: AutomationCreateInput[] = [];
  const store = async (next: AutomationCreateInput) => {
    sent.push(next);
    return { ...saved, ...next } as AutomationSummary;
  };
  useAutomationsStore.setState({
    catalog: ACTION_CATALOG_FIXTURE,
    libraries: { all: { ...EMPTY_LIBRARY, definitions: mode === 'edit' ? [saved] : [] } },
    gateway: createFakeGateway({ createAutomation: store, updateAutomation: (_id, next) => store(next), ...gateway }),
  });
  useAutomationsNav.setState({
    editorTarget: mode === 'edit' ? { mode, automationId: 'auto-1' } : { mode, draft: input },
    detailsAutomationId: null,
    webhooksToConnect: {},
    parkedEditor: null,
    editorDirty: false,
  });
  render(<AutomationEditor />);
  return sent;
}

const save = () => screen.getByTestId('automations-editor-save');
const listed = () => screen.getAllByTestId(/^automations-editor-issue-\d+$/).map((link) => link.textContent);
const follow = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => vi.clearAllMocks());

it('lists every missing part of a new automation and blocks Create until all are filled in', async () => {
  open('new', [NO_PROMPT, notify('n0', []), NO_CONDITION], { triggers: [ONCE] });
  expect(screen.getByText('4 to fix')).toBeInTheDocument();
  expect(listed()).toEqual([
    'On a schedule: Pick a date and time for the one-off run.',
    'Ask agent: Write what the agent should do.',
    'Notify me: Write the message to send.',
    'If … otherwise: Add a condition.',
  ]);
  expect(save()).toHaveAttribute('aria-disabled', 'true');

  await follow('Ask agent: Write what the agent should do.');
  await userEvent.keyboard('Triage');
  await follow('Notify me: Write the message to send.');
  await userEvent.keyboard('Done');
  await follow('If … otherwise: Add a condition.');
  await userEvent.keyboard('{Enter}');
  await follow('If … otherwise: Fill in what to compare with.');
  await userEvent.keyboard('x');
  await follow('On a schedule: Pick a date and time for the one-off run.');
  expect(document.activeElement).toHaveAccessibleDescription('Pick a date and time for the one-off run.');
  fireEvent.change(document.activeElement!, { target: { value: '2027-01-01T09:00' } });

  expect(await screen.findByText('Looks good · ready to create')).toBeInTheDocument();
  expect(save()).not.toHaveAttribute('aria-disabled');
});

it.each<[string, AutomationStep, string, string]>([
  ['a needed field after an optional one', HTTP, 'Run an action: Fill in "URL".', 'step-config-h1-form-url'],
  [
    'an action still to pick',
    { ...HTTP, actionId: '' },
    'Run an action: Choose an action for this step.',
    'step-config-h1-catalog-search',
  ],
  [
    'the worktree menu',
    { ...NO_PROMPT, prompt: ['go'], worktree: { branchName: [] } },
    'Ask agent: Name the branch for the worktree.',
    'step-config-a1-worktree',
  ],
  [
    'the closed options',
    { ...NO_PROMPT, prompt: ['go'], expects: [{ key: '', type: 'text' }] },
    'Ask agent: An expected result needs a name.',
    'step-config-a1-advanced-toggle',
  ],
  [
    'a block without steps',
    { id: 'r1', kind: 'retry', maxAttempts: 3, steps: [] },
    'Retry on failure: Add a step inside this block.',
    'retry-recipe-r1-add',
  ],
  [
    'a step inside a block',
    { ...NO_CONDITION, then: [NO_PROMPT] },
    'Ask agent: Write what the agent should do.',
    'step-config-a1-prompt',
  ],
])('the link goes to %s', async (_name, step, link, target) => {
  open('new', [step]);
  await follow(link);
  await waitFor(() => expect(screen.getByTestId(`automations-${target}`)).toHaveFocus());
  // A second click works too, after the person looked elsewhere.
  screen.getByTestId('automations-editor-name').focus();
  await follow(link);
  await waitFor(() => expect(screen.getByTestId(`automations-${target}`)).toHaveFocus());
});

it('a choice an action needs starts with the option it shows, and an older step without it says so', async () => {
  const sent = open('edit', [{ id: 'c1', kind: 'run_action', actionId: 'run_command', params: { script: ['ls'] } }]);
  await click('automations-step-setup-c1');
  expect(screen.getByTestId('automations-step-config-c1-form-runIn')).toHaveTextContent('Choose');

  await click('automations-recipe-root-add');
  await click('automations-recipe-root-add-action-run_command');
  expect(listed()).toEqual(['Run an action: Fill in "Run in".', 'Run an action: Fill in "Script".']);
  await follow('Run an action: Fill in "Script".');
  await userEvent.keyboard('pwd');
  await userEvent.click(save());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.definition.steps[1]).toMatchObject({ params: { script: ['pwd'], runIn: ['project root'] } });
});

it.each<[string, AutomationStep, string]>([
  ['a timer', { id: 's', kind: 'wait', seconds: 0 }, 'Wait'],
  ['a form', { id: 's', kind: 'ask_me', title: 'Pick one', fields: [] }, 'Pick one'],
  ['a condition', { ...NO_CONDITION, id: 's' }, 'If … otherwise1 step'],
  [
    'a loop',
    { id: 's', kind: 'loop', mode: 'until', match: 'all', conditions: [], maxIterations: 5, steps: [notify('n1')] },
    'Repeat while / untilat most 5 times · 1 step',
  ],
])('says once what %s still needs, not also in its summary', (_name, step, heading) => {
  open('edit', [step]);
  expect(screen.getByTestId('automations-step-issues-s')).toBeInTheDocument();
  expect(screen.getByTestId('automations-step-setup-s').textContent).toBe(heading);
});

it('an automation saved with empty steps warns about them and still saves another change', async () => {
  const sent = open('edit', [NO_PROMPT, NO_CONDITION]);
  expect(screen.getByText('2 to check · ready to save')).toBeInTheDocument();
  for (const id of ['a1', 'if1'])
    expect(screen.getByTestId(`automations-step-issues-${id}`)).toHaveAttribute('data-level', 'warning');

  await userEvent.type(screen.getByTestId('automations-editor-name'), '!');
  await userEvent.click(save());
  await waitFor(() => expect(useAutomationsNav.getState().editorTarget).toBeNull());
  expect(sent).toMatchObject([{ name: 'Mine!' }]);
});

it('an empty step that is added to a saved automation blocks Save, and the old one still only warns', async () => {
  open('edit', [NO_PROMPT]);
  await click('automations-recipe-root-add');
  await click('automations-recipe-root-add-verb-notify');
  expect(screen.getByText('1 to fix')).toBeInTheDocument();
  expect(save()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('automations-step-issues-a1')).toHaveAttribute('data-level', 'warning');
});

it("puts the daemon's complaint about a trigger on that trigger", async () => {
  const message = 'Pick a time for the schedule.';
  const rejection = new ApiRequestError('nope', [{ stepId: null, triggerId: 'w1', message }]);
  open('edit', [notify('n1')], {
    triggers: [HOOK],
    gateway: {
      getAutomation: async () => {
        throw new Error('down');
      },
      updateAutomation: async () => {
        throw rejection;
      },
    },
  });
  await userEvent.click(save());
  expect(await screen.findByTestId('automations-trigger-w1-issues')).toHaveTextContent(message);
  expect(listed()).toEqual([`Webhook: ${message}`]);
});

it.each([
  ['Create opens a new automation whose webhook has to connect', 'new' as const, { 'auto-1': ['w1'] }],
  ['Save leaves a webhook alone that was saved before', 'edit' as const, {}],
])('%s', async (_name, mode, webhooksToConnect) => {
  open(mode, [notify('n1')], { triggers: [HOOK], gateway: { getAutomation: async () => ({}) as never } });
  await userEvent.click(save());
  await waitFor(() => expect(useAutomationsNav.getState().editorTarget).toBeNull());
  expect(useAutomationsNav.getState()).toMatchObject({
    webhooksToConnect,
    detailsAutomationId: mode === 'new' ? 'auto-1' : null,
    editorDirty: false,
  });
});

it('Save connects a webhook added to a saved automation', async () => {
  open('edit', [notify('n1')]);
  await click('automations-when-add');
  await click('automations-when-add-webhook');
  await userEvent.click(save());
  await waitFor(() => expect(useAutomationsNav.getState().webhooksToConnect['auto-1']).toHaveLength(1));
  expect(useAutomationsNav.getState()).toMatchObject({ editorTarget: null, detailsAutomationId: 'auto-1' });
});
