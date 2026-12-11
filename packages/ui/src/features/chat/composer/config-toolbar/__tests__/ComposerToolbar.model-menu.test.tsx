/** What the model control and its menu show: labels, rows, sections, tuning and the provider tabs. */
import { describe, expect, it } from 'vitest';
import {
  api,
  CLAUDE,
  CODEX,
  extras,
  modelRow,
  modelTrigger,
  openModelMenu,
  PORT,
  providerTab,
  renderToolbar,
  seedCatalog,
  thread,
} from './toolbar-rig';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdapterInfo, AdapterModel, Chat } from '@qlan-ro/mainframe-types';
import { getDraftConfig, setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useSettingsStore } from '@/store/settings';

const ROW = 'composer-model-select-option-';
const testIds = (pattern: RegExp) => screen.getAllByTestId(pattern).map((el) => el.dataset.testid!);
const claudeWith = (...models: AdapterModel[]): AdapterInfo => ({ ...CLAUDE, models });

const TUNABLE: AdapterModel = {
  id: 'tunable',
  label: 'Tunable',
  defaultEffort: 'medium',
  supportedEfforts: ['low', 'medium', 'high', 'ultra'],
  supportsFast: true,
};
const HAIKU: AdapterModel = { id: 'haiku', label: 'Haiku 4' };
const OPUS_1M: AdapterModel = {
  id: 'opus[1m]',
  label: 'Opus 5.5',
  resolvedModel: 'claude-opus-5-5[1m]',
  contextWindow: 1_000_000,
  supportedEfforts: ['low', 'high'],
};
const OPUS: AdapterModel = { ...OPUS_1M, id: 'opus', resolvedModel: 'claude-opus-5-5' };
const OPUS_250K: AdapterModel = { ...OPUS, contextWindow: 250_000 };

it.each<[string, AdapterModel[], Partial<Chat>, { name: string; effort?: string; rows: string[] }]>([
  [
    "the chat's effort",
    [TUNABLE, HAIKU],
    { model: 'tunable', effort: 'high' },
    { name: 'Tunable', effort: 'High', rows: ['default', 'tunable', 'haiku'] },
  ],
  [
    "the model's default effort",
    [TUNABLE],
    { model: 'tunable', effort: null },
    { name: 'Tunable', effort: 'Medium', rows: ['default', 'tunable'] },
  ],
  [
    'no effort for a model without one',
    [TUNABLE, HAIKU],
    { model: 'haiku' },
    { name: 'Haiku 4', rows: ['default', 'tunable', 'haiku'] },
  ],
  [
    'a saved model its endpoint no longer lists',
    [HAIKU],
    { model: 'cliproxy/sol' },
    { name: 'cliproxy/sol', rows: ['cliproxy/sol', 'default', 'haiku'] },
  ],
  [
    'one row for a native-1M alias',
    [OPUS_1M, OPUS],
    { model: 'opus', effort: 'low' },
    { name: 'Opus 5.5 · 1M', effort: 'Low', rows: ['default', 'opus'] },
  ],
  [
    'two rows for two reported windows',
    [OPUS_1M, OPUS_250K],
    { model: 'opus', effort: 'low' },
    { name: 'Opus 5.5 · 250K', effort: 'Low', rows: ['default', 'opus[1m]', 'opus'] },
  ],
  [
    'a pinned model in place of its alias',
    [OPUS_1M, OPUS],
    { model: 'claude-opus-5-5', effort: 'low' },
    { name: 'Opus 5.5 · 1M', effort: 'Low', rows: ['default', 'claude-opus-5-5'] },
  ],
])('names the model and checks its row: %s', async (_case, models, chat, { name, effort, rows }) => {
  seedCatalog(claudeWith(...models));
  renderToolbar(chat);
  expect(modelTrigger()).toHaveAttribute('aria-label', `Provider and model: ${effort ? `${name} ${effort}` : name}`);

  await openModelMenu();

  expect(testIds(/^composer-model-(select-option|older|group)-/)).toEqual(rows.map((id) => ROW + id));
  const checked = rows.filter((id) => modelRow(id).querySelector('svg.lucide-check') !== null);
  expect(checked).toEqual([chat.model]);
  expect(modelRow(chat.model!)).toHaveAccessibleName(`${name}, selected`);
  expect(screen.queryAllByTestId(/-tuning$/)).toHaveLength(effort ? 1 : 0);

  fireEvent.click(modelRow(chat.model!));
  expect(api.setChatConfig).not.toHaveBeenCalled();
});

describe('a Codex chat that leaves its model and effort open', () => {
  const codex = {
    ...CODEX,
    models: [
      { id: 'small', label: 'Small', supportedEfforts: ['low', 'medium'], isDefault: true },
      { id: 'big', label: 'Big', supportedEfforts: ['low', 'xhigh'] },
    ],
  } as AdapterInfo;
  const open = { adapterId: 'codex', model: undefined, effort: undefined };
  const label = () => modelTrigger().getAttribute('aria-label');

  it('shows what the CLI configuration makes it start at', async () => {
    seedCatalog(codex);
    api.getCliDefaults.mockResolvedValue({ model: 'big', effort: 'xhigh' });
    renderToolbar(open);
    await waitFor(() => expect(label()).toBe('Provider and model: Use CLI setting · Big Extra-high'));
  });

  it('keeps what its session runs at when the settings change, until it stops', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('big');
    api.getCliDefaults.mockResolvedValue({ model: 'big', effort: 'xhigh' });
    const { broadcast } = renderToolbar({ ...open, processState: 'idle', sessionEffort: 'xhigh' });
    await waitFor(() => expect(label()).toBe('Provider and model: Big Extra-high'));

    const defaults = { defaultModel: 'small', defaultEffort: 'low' } as const;
    await act(async () => useSettingsStore.getState().loadProviders({ codex: defaults }));
    expect(label()).toBe('Provider and model: Big Extra-high');
    const menu = within(await openModelMenu());
    const efforts = () => menu.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(efforts()).toEqual(['Low', 'Extra-high']);

    api.getEffectiveModel.mockResolvedValue(null);
    broadcast({ ...open, processState: null });
    await waitFor(() => expect(label()).toBe('Provider and model: Small Low'));
    expect(efforts()).toEqual(['Low', 'Medium']);
  });

  it.each([
    ['the model its session holds', { model: 'big', effort: 'xhigh' }, 'Big Extra-high'],
    ['the effort alone when that fails too', new Error('502'), 'Use CLI setting Extra-high'],
  ] as const)('shows, while its running model cannot be read, %s', async (_case, held, shown) => {
    seedCatalog(codex);
    if (held instanceof Error) api.getCliDefaults.mockRejectedValue(held);
    else api.getCliDefaults.mockResolvedValue(held);
    renderToolbar({ ...open, sessionEffort: 'xhigh' });
    await waitFor(() => expect(label()).toBe(`Provider and model: ${shown}`));
  });
});

it('folds older and endpoint models into sections below; a draft picks from any of them at once', async () => {
  seedCatalog(
    claudeWith(
      { id: 'cliproxy/sol', label: 'gpt-5.6-sol', group: 'CLIProxyAPI' },
      { id: 'claude-opus-4-1-20250805', label: 'Opus 4.1', isOlder: true },
      { id: 'cliproxy/kimi', label: 'kimi-k3', group: 'CLIProxyAPI' },
      HAIKU,
    ),
  );
  extras.state.chatId = '__LOCALID_draft';
  setDraftConfig('__LOCALID_draft', { projectId: 'p1', adapterId: 'claude', model: 'default', cliModel: 'haiku' });
  renderToolbar(null);
  await openModelMenu();
  const order = () => testIds(/^composer-model-(select-option|older-header|group-header)/);
  const OLDER = 'composer-model-older-header';
  const GROUP = 'composer-model-group-header-cliproxyapi';

  expect(order()).toEqual([`${ROW}default`, `${ROW}haiku`, OLDER, GROUP]);
  expect(screen.getByTestId(OLDER)).toHaveTextContent('Older models');
  expect(screen.getByTestId(GROUP)).toHaveTextContent('CLIProxyAPI');
  fireEvent.click(screen.getByTestId(OLDER));
  fireEvent.click(screen.getByTestId(GROUP));
  const older = `${ROW}claude-opus-4-1-20250805`;
  expect(order()).toEqual([
    `${ROW}default`,
    `${ROW}haiku`,
    OLDER,
    older,
    GROUP,
    `${ROW}cliproxy/sol`,
    `${ROW}cliproxy/kimi`,
  ]);

  for (const id of ['claude-opus-4-1-20250805', 'cliproxy/kimi', 'haiku']) {
    fireEvent.click(modelRow(id));
    expect(getDraftConfig('__LOCALID_draft')?.model).toBe(id);
    expect(modelRow(id)).not.toHaveAttribute('aria-disabled');
  }
  expect(api.setChatConfig).not.toHaveBeenCalled();
});

it.each([
  ['the inherited values', { effort: null }, 'Medium', 'unchecked', { fast: true }],
  ["the chat's own", { effort: 'high', fast: true }, 'High', 'checked', { fast: false }],
] as const)("lists the model's own efforts and options, set to %s", async (_case, tuning, level, fast, toggled) => {
  seedCatalog(claudeWith(TUNABLE));
  renderToolbar({ model: 'tunable', ...tuning });
  const menu = within(await openModelMenu());

  const efforts = menu.getAllByRole('menuitemradio');
  expect(efforts.map((item) => item.textContent)).toEqual(['Low', 'Medium', 'High', 'Ultra']);
  expect(efforts.filter((item) => item.dataset.state === 'checked').map((item) => item.textContent)).toEqual([level]);
  const option = menu.getByRole('menuitemcheckbox');
  expect(option).toHaveTextContent('Fast mode');
  expect(option).toHaveAttribute('data-state', fast);

  fireEvent.click(option);
  expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', toggled);
  expect(screen.getByTestId('composer-provider-model-popover')).toBeInTheDocument();
});

it('mid-turn the model stays readable and says why it is locked, but does not open', () => {
  thread.isRunning = true;
  renderToolbar();

  expect(modelTrigger()).toHaveAttribute(
    'aria-label',
    'Provider and model: Sonnet 4.5 High. Model changes apply after this turn',
  );
  expect(modelTrigger()).toHaveAttribute('aria-disabled', 'true');
  expect(modelTrigger()).not.toBeDisabled();
  fireEvent.pointerDown(modelTrigger(), { button: 0 });
  fireEvent.keyDown(modelTrigger(), { key: 'Enter' });
  expect(screen.queryByTestId('composer-provider-model-popover')).toBeNull();
});

describe('provider tabs', () => {
  it('before the first message pick an installed provider, with its default model', async () => {
    const flash = { id: 'flash', label: 'Gemini Flash', description: 'Fast model', isDefault: true };
    const gemini = { ...CLAUDE, id: 'gemini', name: 'Gemini', models: [flash, { ...HAIKU, isDefault: false }] };
    seedCatalog(CLAUDE, gemini, { ...CODEX, installed: false });
    const { broadcast } = renderToolbar();
    await openModelMenu();
    expect(providerTab('codex')).toBeDisabled();

    fireEvent.mouseDown(providerTab('claude'));
    expect(api.setChatConfig).not.toHaveBeenCalled();
    fireEvent.mouseDown(providerTab('gemini'));
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { adapterId: 'gemini', model: 'flash' });

    broadcast({ adapterId: 'gemini', model: 'flash' });
    expect(modelRow('flash')).toHaveTextContent('Fast model · default');
    expect(modelRow('haiku')).not.toHaveTextContent('default');
  });

  it.each([
    ['the first message', 'main', [], 'Pick a provider before your first message.', 2],
    [
      'later ones',
      'main',
      [{ id: 'm1' }],
      'Switching keeps this chat. The new provider gets its history with your next message.',
      2,
    ],
    // A side chat's provider is a copy of its parent's (#344).
    ['a side chat, which has none', 'side', [{ id: 'm1' }], undefined, 0],
  ] as const)('and their footer, for %s', async (_case, variant, messages, footer, tabs) => {
    seedCatalog(CLAUDE, CODEX);
    thread.messages = [...messages];
    renderToolbar({}, variant);
    const menu = within(await openModelMenu());

    expect(screen.queryByTestId('composer-provider-footer')?.textContent).toBe(footer);
    expect(menu.queryAllByRole('tab').filter((tab) => !tab.hasAttribute('disabled'))).toHaveLength(tabs);
    expect(modelRow('sonnet')).toBeInTheDocument();
    expect(screen.getByTestId('composer-permission-mode-select')).toBeInTheDocument();
  });

  // In the daemon's refusal order.
  it.each<[string, Partial<Chat>, number, string]>([
    ['a side chat', { temporary: true, parentChatId: 'p1' }, 0, "Side chats keep their parent's provider"],
    ['a temporary chat', { temporary: true }, 0, "Temporary chats can't switch providers"],
    ['a waiting chat', { displayStatus: 'waiting' }, 2, 'Wait for the current turn to finish or interrupt it'],
    ['a working chat', { processState: 'working' }, 0, 'Wait for the current turn to finish or interrupt it'],
    ['queued messages', {}, 1, 'Send or cancel queued messages before switching providers'],
    [
      'background work',
      { backgroundActivity: { total: 1, byKind: {}, tasks: [] } },
      0,
      'Claude is still running background agents or commands, and switching would end them. Wait for them to finish, or press Stop, then switch.',
    ],
  ])('are blocked, and say why, by %s', async (_case, chat, queued, reason) => {
    seedCatalog(CLAUDE, CODEX);
    thread.messages = [{ id: 'm1' }];
    extras.queued = Object.fromEntries(Array.from({ length: queued }, (_, i) => [`q${i}`, {}]));
    renderToolbar(chat);
    await openModelMenu();

    expect(screen.getByTestId('composer-provider-blocked')).toHaveTextContent(reason);
    expect(providerTab('codex')).toBeDisabled();
    expect(screen.getByTestId('composer-adapter-switch-blocked-codex')).toContainElement(providerTab('codex'));
    expect(providerTab('claude')).toBeEnabled();
    expect(screen.queryByTestId('composer-adapter-switch-blocked-claude')).toBeNull();
  });
});
