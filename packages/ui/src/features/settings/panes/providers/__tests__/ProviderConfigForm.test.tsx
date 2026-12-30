import { SessionDefaults } from '../SessionDefaults';
import { pick } from '../../shared/select-test';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { resolveDraftDefaults } from '@/features/sessions/new-thread/resolve-draft-defaults';
import userEvent from '@testing-library/user-event';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSettingsStore } from '@/store/settings';
import { ProviderRow } from '../ProvidersPane';

const save = vi.hoisted(() => vi.fn((): Promise<void> => Promise.resolve()));
vi.mock('@/lib/use-cli-model', () => ({ useCliModel: () => null }));
vi.mock('@/lib/api/settings', () => ({ updateProviderSettings: save, getConfigConflicts: () => Promise.resolve([]) }));

const opus = { id: 'opus', label: 'Opus', isDefault: true, supportedEfforts: ['low', 'high', 'ultra'] };
const proxy = ['gpt-5.6-sol', 'gpt-5.4-mini'].map((id) => ({ id: `cliproxy/${id}`, label: id, group: 'CLIProxyAPI' }));

const stored = (id = 'claude') => useSettingsStore.getState().providers[id];
const byId = (name: string, id = 'claude') => screen.getByTestId(`settings-${id}-${name}`);
/** The model picker opens on pointer-down, the selects on click. */
const openModels = () => fireEvent.click(byId('model-dropdown-trigger'));

function show({
  id = 'claude' as string,
  name = id as string,
  config = undefined as object | undefined,
  models = [opus, ...proxy] as object[],
  autoMode = undefined as unknown,
}) {
  useSettingsStore.setState({ selectedProvider: id, providers: { [id]: config as ProviderConfig } });
  const adapter = {
    id,
    name,
    installed: true,
    capabilities: { planMode: true, autoMode },
    models,
  } as unknown as AdapterInfo;
  render(
    <>
      <SessionDefaults port={31415} adapters={[adapter]} />
      <ProviderRow port={31415} adapter={adapter} />
    </>,
  );
  return adapter;
}

const PICKERS: Record<string, string> = {
  'reasoning-summary': 'Reasoning summary',
  'cliproxy-small-fast-model': 'Background model',
};
function choose(control: string, option: string, id: string) {
  if (control === 'mode-option-yolo') return fireEvent.click(pick('Permissions', 'Unattended'));
  if (control === 'plan-mode-toggle') return fireEvent.click(screen.getByTestId('settings-plan-mode'));
  if (control === 'default-effort') {
    openModels();
    fireEvent.pointerMove(screen.getByTestId('composer-model-select-option-opus'));
    return fireEvent.click(screen.getByTestId('composer-model-opus-bar-ultra'));
  }
  if (control in PICKERS) return fireEvent.click(pick(PICKERS[control]!, option));
  fireEvent.click(byId(control, id));
}
beforeEach(() => save.mockReset().mockResolvedValue(undefined));

it.each<[string, string, object, string, object, object?]>([
  ['mode-option-yolo', '', {}, 'claude', { defaultMode: 'yolo' }],
  ['system-prompt-toggle', '', {}, 'claude', { systemPrompt: 'enabled' }],
  ['system-prompt-toggle', '', { systemPrompt: 'enabled' }, 'claude', { systemPrompt: '' }, {}],
  ['plan-mode-toggle', '', {}, 'claude', { defaultPlanMode: 'true' }],
  ['plan-mode-toggle', '', { defaultPlanMode: 'true' }, 'claude', { defaultPlanMode: 'false' }],
  [
    'default-effort',
    'Ultra',
    { defaultModel: 'opus' },
    'claude',
    { defaultEffort: 'ultra' },
    { defaultModel: 'opus', defaultEffort: 'ultra' },
  ],
  ['reasoning-summary', 'Concise', {}, 'codex', { reasoningSummary: 'concise' }],
  // The proxy knows its models by their bare id.
  ['cliproxy-small-fast-model', 'gpt-5.4-mini', {}, 'claude', { cliproxySmallFastModel: 'gpt-5.4-mini' }],
  [
    'cliproxy-small-fast-model',
    'Auto (fastest available)',
    { cliproxySmallFastModel: 'gpt-5.6-sol' },
    'claude',
    { cliproxySmallFastModel: '' },
    {},
  ],
])('%s %s, from %j, saves for %s %j', async (control, option, config, id, patch, after = patch) => {
  show({ id, config });
  choose(control, option, id);
  expect(save).toHaveBeenCalledExactlyOnceWith(31415, id, patch);
  // '' tells the daemon to drop the key, so the store drops it too.
  await act(async () => {});
  expect(stored(id)).toEqual(after);
});

it('saves the executable path once, on blur, keeps it through a later change, and clears it with ""', () => {
  show({});
  fireEvent.keyDown(byId('program'), { key: 'Enter' });
  fireEvent.click(screen.getByText('Use another program…'));
  const input = byId('executable-path-input');
  fireEvent.change(input, { target: { value: '/bin/claude' } });
  expect(save).not.toHaveBeenCalled();
  fireEvent.blur(input);
  expect(save).toHaveBeenCalledExactlyOnceWith(31415, 'claude', { executablePath: '/bin/claude' });
  fireEvent.click(byId('system-prompt-toggle'));
  expect(stored()).toEqual({ executablePath: '/bin/claude', systemPrompt: 'enabled' });

  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(save).toHaveBeenLastCalledWith(31415, 'claude', { executablePath: '' });
  expect(stored()).toEqual({ systemPrompt: 'enabled' });
});

/** Holds each save until the test settles it. */
function holdSave() {
  let settle!: (error?: Error) => void;
  save.mockReturnValueOnce(new Promise((resolve, reject) => (settle = (e) => (e ? reject(e) : resolve()))));
  return (error?: string) => act(async () => settle(error === undefined ? undefined : new Error(error)));
}

it.each([
  ['system-prompt-toggle', '', 'claude'],
  ['plan-mode-toggle', '', 'claude'],
  ['mode-option-yolo', '', 'claude'],
  ['default-effort', 'Ultra', 'claude'],
  ['cliproxy-small-fast-model', 'gpt-5.4-mini', 'claude'],
  ['reasoning-summary', 'Concise', 'codex'],
])('puts %s back and says why when saving %s fails for %s', async (control, option, id) => {
  const config = { defaultModel: 'opus', defaultMode: 'acceptEdits' };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  show({ id, config });
  const fail = holdSave();
  choose(control, option, id);
  if (!['mode-option-yolo', 'plan-mode-toggle'].includes(control)) expect(stored(id)).not.toEqual(config);
  expect(screen.queryByRole('alert')).toBeNull();
  await fail('disk full');
  expect(stored(id)).toEqual(config);
  if (control === 'plan-mode-toggle' || control === 'mode-option-yolo') {
    const field = control === 'plan-mode-toggle' ? 'settings-plan-mode' : 'settings-permissions-group';
    expect(screen.getByTestId(field)).toHaveAccessibleDescription(/Not saved.*disk full/);
  }
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved');
});

it('puts the cursor in the program’s path after Use another program…', async () => {
  const user = userEvent.setup();
  show({});
  await user.click(byId('program'));
  await user.click(screen.getByRole('menuitem', { name: 'Use another program…' }));
  expect(screen.getByLabelText('Program path')).toHaveFocus();
});

it('leaves the next worker’s provider settings alone when a save of the last one fails late', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const local = getActiveDaemon();
  show({});
  const fail = holdSave();
  fireEvent.click(byId('system-prompt-toggle'));
  try {
    act(() => {
      setActiveDaemon({ ...local, id: 'next' });
      useSettingsStore.setState({ providers: { claude: { systemPrompt: 'enabled' } } });
    });
    await fail('disk full');
    expect(stored()).toEqual({ systemPrompt: 'enabled' });
  } finally {
    setActiveDaemon(local);
  }
});

it('puts a refused executable path back in its field, and clears the error on the next save', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  show({ config: { executablePath: '/bin/claude' } });
  fireEvent.keyDown(byId('program'), { key: 'Enter' });
  fireEvent.click(screen.getByText('Use another program…'));
  const input = byId('executable-path-input');
  const type = (value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };
  const fail = holdSave();
  type('/bin/other');
  await fail('disk full');
  expect(input).toHaveValue('/bin/claude');
  expect(screen.getByRole('alert')).toHaveTextContent('disk full');
  type('/bin/third');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(input).toHaveValue('/bin/third');
});

it.each([
  ['the earlier one was saved', undefined, 'enabled'],
  ['the earlier one failed too', 'disk full', undefined],
])('goes back to the last saved value when the newest of two changes fails and %s', async (_name, first, kept) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  show({});
  const [settleFirst, settleSecond] = [holdSave(), holdSave()];
  fireEvent.click(byId('system-prompt-toggle'));
  fireEvent.click(byId('system-prompt-toggle'));
  await settleSecond('newest refused');
  await settleFirst(first);
  expect(stored()?.systemPrompt).toBe(kept);
  expect(screen.getByRole('alert')).toHaveTextContent('newest refused');
});

it('separates the CLI’s own model from an explicit one, through to a new draft', () => {
  const inherit = { id: 'default', label: 'Use Claude Code’s setting', isDefault: true };
  const adapter = show({ name: 'Claude Code', models: [inherit, { id: 'claude-opus-5-5', label: 'Opus 5.5' }] });
  openModels();
  expect(screen.getAllByTestId('composer-model-select-option-default')).toHaveLength(1);
  fireEvent.click(screen.getByTestId('composer-model-select-option-claude-opus-5-5'));
  expect(save).toHaveBeenLastCalledWith(31415, 'claude', { defaultModel: 'claude-opus-5-5' });
  expect(resolveDraftDefaults('p1', adapter, stored()).model).toBe('claude-opus-5-5');
  fireEvent.click(screen.getByTestId('composer-model-select-option-default'));
  expect(save).toHaveBeenLastCalledWith(31415, 'claude', { defaultModel: '' });
  expect(byId('model-dropdown-trigger')).toHaveTextContent('Use Claude Code’s setting');
});

it('shows one readable context choice while preserving the saved provider alias', () => {
  const large = { id: 'opus[1m]', label: 'Opus 5.5', resolvedModel: 'claude-opus-5-5[1m]', contextWindow: 1_000_000 };
  const models = [large, { ...large, id: 'opus', resolvedModel: 'claude-opus-5-5' }];
  show({ models, config: { defaultModel: 'opus[1m]' } });
  expect(byId('model-dropdown-trigger')).toHaveTextContent('Opus 5.5 · 1M');
  openModels();
  expect(screen.getByTestId('composer-model-select-option-opus[1m]')).toHaveTextContent('Opus 5.5 · 1M');
  expect(screen.queryByTestId('composer-model-select-option-opus')).not.toBeInTheDocument();
  expect(stored()?.defaultModel).toBe('opus[1m]');
});

it('calls the session modes what the composer calls them', () => {
  show({ autoMode: true, models: [opus] });
  expect(pick('Permissions', 'Auto')).toHaveAccessibleDescription('The agent decides what needs approval');
});

it.each([
  ['with both', true, proxy, {}, '2 models available'],
  ['with neither', false, [], {}, undefined],
  ['when the adapter does not say', undefined, [], {}, undefined],
  ['when the proxy ran before and stopped', true, [], { cliproxyEverRan: 'true' }, 'Not running'],
])('offers the Auto mode and the proxy’s part only where they are: %s', (_name, autoMode, proxied, config, status) => {
  show({ autoMode, config, models: [opus, ...proxied] });
  const offered = (name: string) => screen.queryByTestId(`settings-claude-${name}`) !== null;
  pick('Permissions', 'Interactive');
  expect(!!screen.queryByRole('option', { name: 'Auto' })).toBe(autoMode === true);
  expect(offered('cliproxy-small-fast-model-group')).toBe(proxied.length > 0);
  expect(screen.queryByTestId('settings-claude-cliproxy-status')?.textContent).toBe(status);
});

it('shows mixed plans, the Auto exception and the saved value after a partial failure', async () => {
  const adapters = ['claude', 'codex'].map(
    (id) =>
      ({
        id,
        name: id === 'claude' ? 'Claude Code' : 'Codex',
        capabilities: { planMode: true, autoMode: id === 'claude' },
      }) as AdapterInfo,
  );
  useSettingsStore.setState({ providers: { claude: { defaultPlanMode: 'true', defaultMode: 'auto' } } });
  render(<SessionDefaults port={31524} adapters={adapters} />);
  expect(screen.getByText('Varies by provider')).toBeVisible();
  expect(screen.getByText(/Codex uses Interactive/)).toBeVisible();
  save.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('disk full'));
  const on = pick('Start in Plan Mode', 'On');
  await act(async () => fireEvent.click(on));
  expect(screen.getByRole('alert')).toHaveTextContent(/Codex.*[Oo]ff.*disk full/);
  expect(screen.getByText('Varies by provider')).toBeVisible();
});

it('explains Codex options before selection and keeps the selected explanation', async () => {
  show({ id: 'codex', config: { defaultModel: 'opus' }, models: [{ ...opus, supportsPersonality: true }] });
  for (const [label, choice, copy] of [
    ['Personality', 'Friendly', 'Warm and helpful. Newer Codex versions use the model’s own tone instead.'],
    ['Reasoning summary', 'Auto', 'Ask for the most detailed summary the model supports.'],
  ] as const) {
    const option = pick(label, choice);
    expect(option).toHaveTextContent(copy);
    await act(async () => fireEvent.click(option));
    expect(screen.getByRole('combobox', { name: label })).toHaveAccessibleDescription(copy);
  }
});
