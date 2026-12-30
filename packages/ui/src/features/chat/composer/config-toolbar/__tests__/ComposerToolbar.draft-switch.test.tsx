/** A draft's provider switch, through the real draft store: the latest choice wins, whatever order the loads finish. */
import { beforeEach, expect, it, vi } from 'vitest';
import {
  CLAUDE,
  CODEX,
  deferred,
  extras,
  modelRow,
  modelTrigger,
  openModelMenu,
  openPermissions,
  providerTab,
  renderToolbar,
  seedCatalog,
} from './toolbar-rig';
import { act, fireEvent, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
import { getProviderSettings } from '@/lib/api/settings';
import { getDraftConfig, setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useNewThreadReady } from '@/features/sessions/runtime/new-thread-ready-store';
import { useSettingsStore } from '@/store/settings';
import { ComposerToolbar } from '../ComposerToolbar';

const DRAFT = '__LOCALID_switch';
type Load = ReturnType<typeof deferred<Record<string, ProviderConfig>>>;
let loads: Load[] = [];

beforeEach(() => {
  loads = [];
  seedCatalog(CLAUDE, CODEX);
  // A filled store keeps the composer from fetching Settings itself, so every load here is a switch's.
  useSettingsStore.getState().loadProviders({ claude: {} });
  vi.mocked(getProviderSettings).mockImplementation(() => {
    const load = deferred<Record<string, ProviderConfig>>();
    loads.push(load);
    return load.promise;
  });
  setDraftConfig(DRAFT, { projectId: 'p1', adapterId: 'claude', model: 'sonnet', effort: 'high' });
  useNewThreadReady.getState().markReady(DRAFT);
  extras.state.chatId = DRAFT;
});

const pickGptAtLow = () => {
  fireEvent.pointerMove(modelRow('gpt'));
  fireEvent.click(screen.getByTestId('composer-model-gpt-bar-low'));
};

const searchAndPick = (query: string) => {
  const field = screen.getByTestId('composer-model-search');
  fireEvent.change(field, { target: { value: query } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

it.each<[string, () => void, number[], Record<string, unknown>]>([
  [
    'a bar of the provider still loading, its load last',
    pickGptAtLow,
    [1, 0],
    { adapterId: 'codex', model: 'gpt', effort: 'low' },
  ],
  [
    'a bar of the provider still loading, its load first',
    pickGptAtLow,
    [0, 1],
    { adapterId: 'codex', model: 'gpt', effort: 'low' },
  ],
  [
    'a bar, then back to the first provider',
    () => {
      pickGptAtLow();
      fireEvent.click(providerTab('claude'));
    },
    [1, 0],
    { adapterId: 'claude', model: 'sonnet', effort: 'high' },
  ],
  [
    'a model of the current provider',
    () => searchAndPick('opus'),
    [0],
    { adapterId: 'claude', model: 'opus', effort: 'high' },
  ],
  [
    'the checked model, picked again by name',
    () => searchAndPick('sonnet'),
    [0],
    { adapterId: 'claude', model: 'sonnet', effort: 'high' },
  ],
  [
    'the checked model, at the bar it already has',
    () => {
      fireEvent.change(screen.getByTestId('composer-model-search'), { target: { value: 'sonnet' } });
      fireEvent.pointerMove(modelRow('sonnet'));
      fireEvent.click(screen.getByTestId('composer-model-sonnet-bar-high'));
    },
    [0],
    { adapterId: 'claude', model: 'sonnet', effort: 'high' },
  ],
])('after the Codex tile, the draft keeps %s', async (_case, then, order, expected) => {
  renderToolbar(null);
  await openModelMenu();
  fireEvent.click(providerTab('codex'));
  then();

  expect(loads).toHaveLength(Math.max(...order) + 1);
  for (const at of order) {
    loads[at]?.resolve({});
    await act(() => new Promise((done) => setTimeout(done)));
  }

  expect(getDraftConfig(DRAFT)).toMatchObject(expected);
});

type Toolbar = ReturnType<typeof renderToolbar>;

it.each<[string, (toolbar: Toolbar) => void | Promise<void>, string]>([
  ['a mode chosen while it loads', ({ cyclePermission }) => cyclePermission(), 'acceptEdits'],
  [
    'that mode through another pick on the loading provider',
    ({ cyclePermission }) => {
      cyclePermission();
      pickGptAtLow();
    },
    'acceptEdits',
  ],
  [
    'the Interactive already shown, picked again',
    async () => {
      await openPermissions();
      fireEvent.click(screen.getByTestId('composer-permission-mode-select-option-default'));
    },
    'default',
  ],
  [
    'Interactive for Auto, which Codex lacks',
    async () => {
      await openPermissions();
      fireEvent.click(screen.getByTestId('composer-permission-mode-select-option-auto'));
    },
    'default',
  ],
])('after the Codex tile, its Unattended default gives way to %s', async (_case, choose, permissionMode) => {
  seedCatalog({ ...CLAUDE, capabilities: { planMode: false, autoMode: true } }, CODEX);
  const toolbar = renderToolbar(null);
  await openModelMenu();
  fireEvent.click(providerTab('codex'));
  await choose(toolbar);

  for (const load of loads) load.resolve({ codex: { defaultMode: 'yolo' } });
  await act(() => new Promise((done) => setTimeout(done)));

  expect(getDraftConfig(DRAFT)).toMatchObject({ adapterId: 'codex', permissionMode });
});

it('a load left behind by another draft settles that draft alone', async () => {
  const OTHER = '__LOCALID_other';
  setDraftConfig(OTHER, { projectId: 'p1', adapterId: 'claude', model: 'sonnet', effort: 'high' });
  useNewThreadReady.getState().markReady(OTHER);
  const { rerender } = renderToolbar(null);
  await openModelMenu();
  fireEvent.click(providerTab('codex'));
  pickGptAtLow();

  fireEvent.click(modelTrigger());
  extras.state.chatId = OTHER;
  rerender(
    <TooltipProvider>
      <ComposerToolbar variant="main" />
    </TooltipProvider>,
  );
  await openModelMenu();
  searchAndPick('opus');
  for (const load of loads) load.resolve({});
  await act(() => new Promise((done) => setTimeout(done)));

  expect(getDraftConfig(DRAFT)).toMatchObject({ adapterId: 'codex', model: 'gpt', effort: 'low' });
  expect(getDraftConfig(OTHER)).toMatchObject({ adapterId: 'claude', model: 'opus', effort: 'high' });
});
