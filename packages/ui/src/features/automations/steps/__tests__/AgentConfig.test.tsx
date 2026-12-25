/**
 * AgentConfig — the Agent step's composer-shaped card: the prompt, the model / permission /
 * worktree chips and their menus, and the advanced disclosure (`AdvancedSection.test.tsx`).
 */
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { EXECUTION_MODES, type AskAgentStep } from '../../contract';
import { useAutomationsStore } from '../../data/use-automations-store';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { AgentConfig } from '../AgentConfig';

vi.mock('@/lib/api/git', () => ({
  getGitBranches: vi.fn(async () => ({ local: [{ name: 'main' }, { name: 'dev' }], current: 'main' })),
}));
vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn(async () => [{ id: 'proj-1', path: '/proj' }]) }));
vi.mock('@/lib/api/skills', () => ({ getSkills: vi.fn(async () => []) }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn() }));

import { getProviderSettings } from '@/lib/api/settings';
import { getSkills } from '@/lib/api/skills';

const ADAPTERS: AdapterInfo[] = [
  {
    id: 'claude',
    name: 'Claude',
    description: '',
    installed: true,
    models: [
      { id: 'opus-4', label: 'Opus 4' },
      { id: 'sonnet-5', label: 'Sonnet 5', isDefault: true },
    ],
    capabilities: { planMode: true, autoMode: true },
  },
  {
    id: 'codex',
    name: 'Codex',
    description: '',
    installed: true,
    models: [{ id: 'gpt-5', label: 'GPT-5', isDefault: true }],
    // No `autoMode` key at all: absent means unsupported.
    capabilities: { planMode: false },
  },
];
/** The daemon lists every provider, with or without saved defaults. */
const saved = (defaults: Record<string, ProviderConfig> = {}) => ({ claude: {}, codex: {}, ...defaults });
const WORKTREE = { baseBranch: 'main', branchName: [] };

function renderCard(overrides: Partial<AskAgentStep> = {}) {
  const step: AskAgentStep = { id: 'a', kind: 'ask_agent', prompt: [], ...overrides };
  const onChange = vi.fn();
  function Host() {
    const [current, setCurrent] = useState(step);
    return (
      <AgentConfig
        step={current}
        onChange={(next) => {
          setCurrent(next);
          onChange(next);
        }}
        tokens={[]}
        testId="cfg"
      />
    );
  }
  render(<Host />);
  return { step, onChange };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAutomationsStore.setState({ scopeProjectId: 'proj-1' });
  resetAdapters();
  seedAdapters(ADAPTERS);
  useSettingsStore.getState().loadProviders(saved());
});

it("writes the prompt, offers the step's own agent's skills, and has no Send button", async () => {
  const { step, onChange } = renderCard({ adapterId: 'codex' });
  await userEvent.type(screen.getByTestId('cfg-prompt'), 'Plan my day');
  expect(onChange).toHaveBeenLastCalledWith({ ...step, prompt: ['Plan my day'] });
  await waitFor(() => expect(vi.mocked(getSkills)).toHaveBeenCalledExactlyOnceWith(0, 'codex', '/proj'));
  expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
});

const PLAIN = 'text-muted-foreground';
it.each<[string, string, Partial<AskAgentStep>, string, string]>([
  ['model', 'Model: Claude · Sonnet 5', {}, 'Sonnet 5', PLAIN],
  ['model', 'Model: Claude · Opus 4', { adapterId: 'claude', model: 'opus-4' }, 'Opus 4', PLAIN],
  ['model', 'Model: Codex · GPT-5', { adapterId: 'codex' }, 'GPT-5', PLAIN],
  ['permission', 'Permission: Interactive', {}, 'Interactive', PLAIN],
  // `plan` is not an execution mode, so it falls back to the first one.
  ['permission', 'Permission: Interactive', { permissionMode: 'plan' }, 'Interactive', PLAIN],
  ['permission', 'Permission: Auto-Edits', { permissionMode: 'acceptEdits' }, 'Auto-Edits', PLAIN],
  // A stored mode keeps its label even where the provider cannot offer it.
  ['permission', 'Permission: Auto', { adapterId: 'codex', permissionMode: 'auto' }, 'Auto', 'text-warning'],
  ['permission', 'Permission: Unattended', { permissionMode: 'yolo' }, 'Unattended', 'text-destructive'],
  ['worktree', 'Worktree: no worktree', {}, 'no worktree', PLAIN],
  ['worktree', 'Worktree: new worktree', { worktree: WORKTREE }, 'new worktree', PLAIN],
  ['worktree', 'Worktree: todo/$id', { worktree: { ...WORKTREE, branchName: ['todo/$id'] } }, 'todo/$id', PLAIN],
])('the %s chip reads "%s" for %j', (chipId, label, overrides, text, tint) => {
  renderCard(overrides);
  const chip = screen.getByTestId(`cfg-${chipId}`);
  expect(chip).toHaveAttribute('aria-label', label);
  expect(chip.textContent).toBe(text);
  expect(chip).toHaveClass(tint);
});

it.each<[string, Record<string, ProviderConfig>, Partial<AskAgentStep>, string, string]>([
  ['the saved mode', { claude: { defaultMode: 'yolo' } }, {}, 'permission', 'Permission: Unattended'],
  [
    "its own provider's saved mode",
    { claude: { defaultMode: 'yolo' }, codex: { defaultMode: 'acceptEdits' } },
    { adapterId: 'codex' },
    'permission',
    'Permission: Auto-Edits',
  ],
  [
    'the mode picked in the step over the saved one',
    { claude: { defaultMode: 'yolo' } },
    { permissionMode: 'default' },
    'permission',
    'Permission: Interactive',
  ],
  ['the saved model', { claude: { defaultModel: 'opus-4' } }, {}, 'model', 'Model: Claude · Opus 4'],
  [
    'the model picked in the step over the saved one',
    { claude: { defaultModel: 'opus-4' } },
    { adapterId: 'claude', model: 'sonnet-5' },
    'model',
    'Model: Claude · Sonnet 5',
  ],
  [
    "the catalogue's default for a saved 'default'",
    { claude: { defaultModel: 'default' } },
    {},
    'model',
    'Model: Claude · Sonnet 5',
  ],
  [
    'a saved model the catalogue does not list',
    { claude: { defaultModel: 'custom-opus' } },
    {},
    'model',
    'Model: Claude · custom-opus',
  ],
])('a chip names what the run uses: %s', async (_case, defaults, overrides, chipId, label) => {
  useSettingsStore.getState().loadProviders({});
  vi.mocked(getProviderSettings).mockResolvedValue(saved(defaults));
  renderCard(overrides);
  await waitFor(() => expect(screen.getByTestId(`cfg-${chipId}`)).toHaveAttribute('aria-label', label));
});

it.each<[string, () => Promise<never>]>([
  ['are loading', () => new Promise(() => {})],
  ['failed to load', () => Promise.reject(new Error('offline'))],
])('claims no mode or model while the saved defaults %s, and still takes a pick', async (_case, load) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  useSettingsStore.getState().loadProviders({});
  vi.mocked(getProviderSettings).mockImplementation(load);
  const user = userEvent.setup();
  const { step, onChange } = renderCard();
  await act(async () => {});
  expect(screen.getByTestId('cfg-model')).toHaveTextContent('Model unknown');
  expect(screen.getByTestId('cfg-permission')).toHaveTextContent('Permission unknown');

  await user.click(screen.getByTestId('cfg-permission'));
  await user.click(screen.getByTestId('cfg-permission-option-default'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, permissionMode: 'default' });
  expect(screen.getByTestId('cfg-permission')).toHaveTextContent('Interactive');
});

it('disables the model chip when no agent is installed', () => {
  resetAdapters();
  renderCard();
  expect(screen.getByTestId('cfg-model')).toHaveTextContent('No agents');
  expect(screen.getByTestId('cfg-model')).toBeDisabled();
});

it('the model menu groups models by provider, and a pick sets both provider and model', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderCard();
  await user.click(screen.getByTestId('cfg-model'));
  expect(screen.getByTestId('cfg-model-menu').textContent).toBe('ClaudeOpus 4Sonnet 5CodexGPT-5');
  await user.click(screen.getByTestId('cfg-model-option-codex-gpt-5'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, adapterId: 'codex', model: 'gpt-5' });
  await user.click(screen.getByTestId('cfg-model'));
  await user.click(screen.getByTestId('cfg-model-option-claude-opus-4'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, adapterId: 'claude', model: 'opus-4' });
});

it.each<[string, string, string, string | undefined, string | undefined]>([
  ['turns Auto into Interactive', 'codex', 'gpt-5', 'auto', 'default'],
  ['keeps Auto where the provider has it', 'claude', 'opus-4', 'auto', 'auto'],
  ['keeps Auto-Edits', 'codex', 'gpt-5', 'acceptEdits', 'acceptEdits'],
  ['keeps Unattended', 'codex', 'gpt-5', 'yolo', 'yolo'],
  ['leaves an unset mode unset', 'codex', 'gpt-5', undefined, undefined],
])('a model pick %s (%s)', async (_case, adapterId, model, before, after) => {
  const user = userEvent.setup();
  const { step, onChange } = renderCard({ adapterId: 'claude', permissionMode: before });
  await user.click(screen.getByTestId('cfg-model'));
  await user.click(screen.getByTestId(`cfg-model-option-${adapterId}-${model}`));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, adapterId, model, permissionMode: after });
});

it.each([
  ['claude', EXECUTION_MODES],
  ['codex', EXECUTION_MODES.filter((mode) => mode !== 'auto')],
])('the permission menu offers %s only the modes it supports, and a pick sets one', async (adapterId, modes) => {
  const user = userEvent.setup();
  const { step, onChange } = renderCard({ adapterId });
  await user.click(screen.getByTestId('cfg-permission'));
  const offered = within(screen.getByTestId('cfg-permission-menu')).getAllByRole('menuitem');
  expect(offered.map((item) => item.dataset.testid)).toEqual(modes.map((mode) => `cfg-permission-option-${mode}`));
  await user.click(screen.getByTestId('cfg-permission-option-acceptEdits'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, permissionMode: 'acceptEdits' });
});

it('the worktree popover turns isolation on, names the branch, picks its base, and turns it off', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderCard();
  await user.click(screen.getByTestId('cfg-worktree'));
  expect(screen.queryByTestId('cfg-worktree-branch')).not.toBeInTheDocument();

  await user.click(screen.getByTestId('cfg-worktree-toggle'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, worktree: WORKTREE });

  // A branch name takes `$` variables only, so "/" stays literal.
  await user.type(screen.getByTestId('cfg-worktree-branch'), '/');
  expect(screen.queryByTestId('cfg-worktree-branch-trigger-popover')).not.toBeInTheDocument();
  expect(onChange).toHaveBeenLastCalledWith({ ...step, worktree: { ...WORKTREE, branchName: ['/'] } });

  await waitFor(() => expect(screen.getByTestId('cfg-worktree-base')).toHaveTextContent('main (current)'));
  await user.click(screen.getByTestId('cfg-worktree-base'));
  await user.click(screen.getByTestId('cfg-worktree-base-option-dev'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, worktree: { baseBranch: 'dev', branchName: ['/'] } });

  await user.click(screen.getByTestId('cfg-worktree-toggle'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, worktree: undefined });
});

it('offers no base branches once the automation has no project', async () => {
  const user = userEvent.setup();
  renderCard({ worktree: WORKTREE });
  await user.click(screen.getByTestId('cfg-worktree'));
  await waitFor(() => expect(screen.getByTestId('cfg-worktree-base')).toHaveTextContent('main (current)'));

  act(() => useAutomationsStore.setState({ scopeProjectId: null }));
  await user.click(screen.getByTestId('cfg-worktree-base'));
  expect(screen.getByTestId('cfg-worktree-base-list')).toBeInTheDocument();
  expect(screen.queryAllByTestId(/^cfg-worktree-base-option-/)).toEqual([]);
});

it('reveals the advanced fields on demand and merges their patches into the step', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderCard();
  expect(screen.queryByTestId('cfg-timeout')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'More options', expanded: false }));
  expect(screen.getByTestId('cfg-timeout')).toBeInTheDocument();
  await user.click(screen.getByTestId('cfg-keepgoing'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, keepGoing: true });
});
