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
  ['permission', 'Permission: Auto', { permissionMode: 'auto' }, 'Auto', 'text-warning'],
  // The daemon runs Auto as Interactive on a provider without it.
  ['permission', 'Permission: Interactive', { adapterId: 'codex', permissionMode: 'auto' }, 'Interactive', PLAIN],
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

it.each<[string, Record<string, ProviderConfig>, Partial<AskAgentStep>, string]>([
  ['the saved mode', { claude: { defaultMode: 'yolo' } }, {}, 'Permission: Unattended'],
  [
    "its own provider's saved mode",
    { claude: { defaultMode: 'yolo' }, codex: { defaultMode: 'acceptEdits' } },
    { adapterId: 'codex' },
    'Permission: Auto-Edits',
  ],
  ['no Auto on Codex', { codex: { defaultMode: 'auto' } }, { adapterId: 'codex' }, 'Permission: Interactive'],
  ['a picked mode', { claude: { defaultMode: 'yolo' } }, { permissionMode: 'default' }, 'Permission: Interactive'],
  ['the saved model', { claude: { defaultModel: 'opus-4' } }, {}, 'Model: Claude · Opus 4'],
  ['a picked model', { claude: { defaultModel: 'opus-4' } }, { model: 'sonnet-5' }, 'Model: Claude · Sonnet 5'],
  ["a saved 'default'", { claude: { defaultModel: 'default' } }, {}, 'Model: Claude · Sonnet 5'],
  ['a saved model off the list', { claude: { defaultModel: 'custom-opus' } }, {}, 'Model: Claude · custom-opus'],
])('a chip names what the run uses: %s', async (_case, defaults, overrides, label) => {
  useSettingsStore.getState().loadProviders({});
  vi.mocked(getProviderSettings).mockResolvedValue(saved(defaults));
  renderCard(overrides);
  expect(await screen.findByRole('button', { name: label })).toBeInTheDocument();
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

it.each(['cfg-model', 'cfg-permission'])(
  'opening %s after a failed load reads the saved defaults again',
  async (chip) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    useSettingsStore.getState().loadProviders({});
    vi.mocked(getProviderSettings).mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    renderCard();
    await act(async () => {});
    expect(getProviderSettings).toHaveBeenCalledOnce();

    vi.mocked(getProviderSettings).mockResolvedValue(
      saved({ claude: { defaultMode: 'yolo', defaultModel: 'opus-4' } }),
    );
    await user.click(screen.getByTestId(chip));
    await waitFor(() => expect(screen.getByTestId('cfg-permission')).toHaveTextContent('Unattended'));
    expect(screen.getByTestId('cfg-model')).toHaveTextContent('Opus 4');
  },
);

it('a step that names no provider shows Claude, which runs it, whatever else is installed', () => {
  const [claude, codex] = ADAPTERS as [AdapterInfo, AdapterInfo];
  seedAdapters([codex, { ...claude, installed: false }]);
  useSettingsStore.getState().loadProviders(saved({ codex: { defaultMode: 'yolo' } }));
  renderCard();
  expect(screen.getByTestId('cfg-model')).toHaveAttribute('aria-label', 'Model: Claude · Sonnet 5');
  expect(screen.getByTestId('cfg-permission')).toHaveAttribute('aria-label', 'Permission: Interactive');
});

it('claims nothing for a step whose provider is not listed, and still offers the others', async () => {
  resetAdapters();
  seedAdapters(ADAPTERS.slice(1));
  const user = userEvent.setup();
  const { step, onChange } = renderCard({ permissionMode: 'auto' });
  expect(screen.getByTestId('cfg-model')).toHaveAttribute('aria-label', 'Model unknown');
  expect(screen.getByTestId('cfg-permission')).toHaveAttribute('aria-label', 'Permission unknown');
  expect(onChange).not.toHaveBeenCalled();

  await user.click(screen.getByTestId('cfg-model'));
  await user.click(screen.getByTestId('cfg-model-option-codex-gpt-5'));
  const picked = { adapterId: 'codex', model: 'gpt-5', permissionMode: 'default' };
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, ...picked });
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

it('a long model menu starts with a search, and Enter takes the first model left', async () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `extra-${i}`, label: `Extra ${i}` }));
  resetAdapters();
  seedAdapters([ADAPTERS[0]!, { ...ADAPTERS[1]!, models: [...ADAPTERS[1]!.models, ...many] }]);
  const user = userEvent.setup();
  const { step, onChange } = renderCard();
  await user.click(screen.getByTestId('cfg-model'));
  await user.type(screen.getByRole('textbox', { name: 'Search models' }), 'extra 7{Enter}');
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, adapterId: 'codex', model: 'extra-7' });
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
