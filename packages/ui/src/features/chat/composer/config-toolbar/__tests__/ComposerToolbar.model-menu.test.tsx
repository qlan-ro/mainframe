/** What the model control and its picker show: labels, rows, sections, tuning and the provider strip. */
import { describe, expect, it } from 'vitest';
import {
  api,
  CLAUDE,
  CODEX,
  effortNames,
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
import { fireEvent, screen, within } from '@testing-library/react';
import type { AdapterInfo, AdapterModel, Chat } from '@qlan-ro/mainframe-types';
import { getDraftConfig, setDraftConfig } from '@/features/sessions/runtime/draft-config';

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
const DEV_SERVER = { id: 'b-1', kind: 'bash', description: 'dev server', startedAt: 1000 } as const;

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
  expect(modelTrigger()).toHaveAttribute(
    'aria-label',
    `Provider and model: Claude · ${effort ? `${name} ${effort}` : name}`,
  );

  await openModelMenu();

  expect(testIds(/^composer-model-(select-option|older)-/)).toEqual(rows.map((id) => ROW + id));
  const checked = rows.filter((id) => modelRow(id).querySelector('svg.lucide-check') !== null);
  expect(checked).toEqual([chat.model]);
  expect(modelRow(chat.model!)).toHaveAccessibleName(`${name}, selected`);
  expect(screen.queryAllByRole('slider')).toHaveLength(effort ? 1 : 0);

  fireEvent.click(modelRow(chat.model!));
  expect(api.setOption).not.toHaveBeenCalled();
});

it('folds older models below and puts endpoint models on their own tile; a draft picks from any of them at once', async () => {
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
  const order = () => testIds(/^composer-model-(select-option|older-header)/);
  const OLDER = 'composer-model-older-header';
  const older = `${ROW}claude-opus-4-1-20250805`;

  expect(order()).toEqual([`${ROW}default`, `${ROW}haiku`, OLDER]);
  expect(screen.getByTestId(OLDER)).toHaveTextContent('Older models');
  fireEvent.click(screen.getByTestId(OLDER));
  expect(order()).toEqual([`${ROW}default`, `${ROW}haiku`, OLDER, older]);
  fireEvent.click(modelRow('claude-opus-4-1-20250805'));
  expect(getDraftConfig('__LOCALID_draft')?.model).toBe('claude-opus-4-1-20250805');

  fireEvent.click(screen.getByTestId('composer-model-group-cliproxyapi'));
  expect(screen.getByTestId('composer-model-group-cliproxyapi')).toHaveAccessibleName('Provider: CLIProxyAPI');
  expect(order()).toEqual([`${ROW}cliproxy/sol`, `${ROW}cliproxy/kimi`]);
  fireEvent.click(modelRow('cliproxy/kimi'));
  expect(getDraftConfig('__LOCALID_draft')?.model).toBe('cliproxy/kimi');
  expect(modelRow('cliproxy/kimi')).not.toHaveAttribute('aria-disabled');
  expect(api.setOption).not.toHaveBeenCalled();
});

it.each([
  ['the inherited values', { effort: null }, 'Medium', 'false', true],
  ["the chat's own", { effort: 'high', fast: true }, 'High', 'true', false],
] as const)("lists the model's own efforts and options, set to %s", async (_case, tuning, level, fast, toggled) => {
  seedCatalog(claudeWith(TUNABLE));
  renderToolbar({ model: 'tunable', ...tuning });
  const menu = await openModelMenu();

  expect(effortNames(menu)).toEqual(['Low', 'Medium', 'High', 'Ultra']);
  expect(within(menu).getByRole('slider')).toHaveAttribute('aria-valuetext', level);
  expect(screen.getByTestId(`composer-model-tunable-effort-${level.toLowerCase()}`)).toHaveAttribute(
    'data-state',
    'checked',
  );
  const option = screen.getByTestId('composer-model-tunable-feature-fast');
  expect(option).toHaveAccessibleName('Fast');
  expect(option).toHaveAttribute('aria-checked', fast);

  fireEvent.click(option);
  expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', 'fast', toggled);
  expect(screen.getByTestId('composer-provider-model-popover')).toBeInTheDocument();
});

it('mid-turn the model stays readable and says why it is locked, but does not open', () => {
  thread.isRunning = true;
  renderToolbar();

  expect(modelTrigger()).toHaveAttribute(
    'aria-label',
    'Provider and model: Claude · Sonnet 4.5 High. Model changes apply after this turn',
  );
  expect(modelTrigger()).toHaveAttribute('aria-disabled', 'true');
  expect(modelTrigger()).not.toBeDisabled();
  fireEvent.pointerDown(modelTrigger(), { button: 0 });
  fireEvent.keyDown(modelTrigger(), { key: 'Enter' });
  expect(screen.queryByTestId('composer-provider-model-popover')).toBeNull();
});

describe('the provider strip', () => {
  it('marks each provider by glyph and names it in full', async () => {
    const neon = { id: 'gemini-4-neon', label: 'Gemini 4 Neon', isDefault: true };
    const google = { ...CLAUDE, id: 'agy', name: 'Google Antigravity', models: [neon] };
    seedCatalog({ ...CLAUDE, name: 'Claude Code' }, CODEX, google);
    renderToolbar();
    await openModelMenu();
    expect(providerTab('agy')).toHaveAccessibleName('Provider: Google Antigravity');
    expect(providerTab('claude')).toHaveAccessibleName('Provider: Claude Code');
    expect(providerTab('claude')).toHaveAttribute('aria-selected', 'true');
    expect(providerTab('codex')).toHaveAttribute('aria-selected', 'false');
  });

  it('before the first message pick an installed provider, with its default model', async () => {
    const flash = { id: 'flash', label: 'Gemini Flash', description: 'Fast model', isDefault: true };
    const gemini = { ...CLAUDE, id: 'gemini', name: 'Gemini', models: [flash, { ...HAIKU, isDefault: false }] };
    seedCatalog(CLAUDE, gemini, { ...CODEX, installed: false });
    const { broadcast } = renderToolbar();
    await openModelMenu();
    expect(providerTab('codex')).toBeDisabled();
    expect(providerTab('codex')).toHaveAccessibleName('Codex is not installed');

    fireEvent.click(providerTab('claude'));
    expect(api.setChatConfig).not.toHaveBeenCalled();
    fireEvent.click(providerTab('gemini'));
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { adapterId: 'gemini', model: 'flash' });

    broadcast({ adapterId: 'gemini', model: 'flash' });
    expect(modelRow('flash')).toHaveAttribute('title', 'Gemini Flash — Fast model');
    expect(modelRow('flash')).toHaveAccessibleName('Gemini Flash, selected');
  });

  it.each([
    ['the first message', 'main', [], ['favourites', 'claude', 'codex']],
    ['later ones', 'main', [{ id: 'm1' }], ['favourites', 'claude', 'codex']],
  ] as const)('offers the providers a chat can move to, for %s', async (_case, variant, messages, tiles) => {
    seedCatalog(CLAUDE, CODEX);
    thread.messages = [...messages];
    renderToolbar({}, variant);
    const menu = within(await openModelMenu());

    const enabled = menu.getAllByRole('tab').filter((tab) => !tab.hasAttribute('disabled'));
    expect(enabled.map((tab) => tab.dataset.testid)).toEqual(
      tiles.map((id) => (id === 'favourites' ? 'composer-model-favourites' : `composer-adapter-select-option-${id}`)),
    );
    expect(modelRow('sonnet')).toBeInTheDocument();
    expect(screen.getByTestId('composer-permission-mode-select')).toBeInTheDocument();
  });

  // A side chat's provider is a copy of its parent's (#344).
  it('is not in a side chat, which lists its own provider’s models, endpoint ones included', async () => {
    seedCatalog(claudeWith(...CLAUDE.models, { id: 'cliproxy/kimi', label: 'kimi-k3', group: 'CLIProxyAPI' }), CODEX);
    thread.messages = [{ id: 'm1' }];
    renderToolbar({}, 'side');
    const menu = within(await openModelMenu());

    expect(menu.queryByRole('tablist')).toBeNull();
    expect(menu.queryByTestId('composer-model-add-provider')).toBeNull();
    expect(testIds(new RegExp(`^${ROW}`))).toEqual([
      `${ROW}default`,
      `${ROW}sonnet`,
      `${ROW}opus`,
      `${ROW}cliproxy/kimi`,
    ]);
    expect(menu.getByRole('listbox')).toHaveAccessibleName('Claude models');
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
      { backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks: [DEV_SERVER] } },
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

  it('stay open beside a command from before a daemon restart', async () => {
    seedCatalog(CLAUDE, CODEX);
    thread.messages = [{ id: 'm1' }];
    const tasks = [{ ...DEV_SERVER, recovered: true as const }];
    renderToolbar({ backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks } });
    await openModelMenu();

    expect(screen.queryByTestId('composer-provider-blocked')).toBeNull();
    expect(providerTab('codex')).toBeEnabled();
  });
});
