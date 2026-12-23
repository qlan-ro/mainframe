// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'mf:ui-prefs';

async function reloadStore() {
  vi.resetModules();
  const { useUiPrefs } = await import('../ui-prefs');
  await useUiPrefs.persist.rehydrate();
  return useUiPrefs;
}

function seed(state: Record<string, unknown>, version: number) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state, version }));
}

const written = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!);

const savedPreferences = {
  sidebarVisible: false,
  sidebarWidth: 320,
  sidebarView: 'tasks' as const,
  dontWarnOnTuningChange: true,
  enterWhileRunning: 'queue' as const,
  chipComposer: false,
  historyTurns: 10,
  transcriptScroller: 'plain' as const,
  activityStripCollapsed: false,
  sessionPanelOpen: true,
  sessionPanelSections: { plan: true, context: false },
  sessionPanelHiddenSections: ['launch' as const],
  dialogSizes: { settings: { width: 920, height: 720 } },
  transcriptWidth: 900,
};

beforeEach(() => localStorage.clear());

it('v4 → v5 turns the Activity/Launch section bits and the card collapse into the panel bit', async () => {
  seed(
    {
      sidebarWidth: 300,
      sessionPanelSections: { activity: true, launch: false, plan: true },
      sessionPanelCollapsed: true,
      transcriptMode: 'verbose',
    },
    4,
  );
  const fresh = await reloadStore();
  expect(fresh.getState()).toMatchObject({
    sidebarWidth: 356,
    sessionPanelOpen: true,
    sidebarView: 'chats',
    finishedWork: 'open',
  });
  expect(fresh.getState().sessionPanelSections).toEqual({ plan: true });
  expect(fresh.getState()).not.toHaveProperty('sessionPanelCollapsed');
  fresh.getState().setSidebarWidth(320);
  expect(written().state).not.toHaveProperty('sessionPanelCollapsed');
  expect(written().state.sessionPanelOpen).toBe(true);
});

it.each([
  ['an empty map, where session defaulted open', {}, true, 256, 316],
  ['session closed with nothing else open', { session: false }, false, 260, 316],
  ['a non-session card open with session closed', { session: false, tasks: true }, true, 340, 396],
  ['a bit that is already one boolean', false, false, 340, 396],
])('v7 → v8 collapses the card map to one panel bit: %s', async (_name, sessionPanelOpen, expected, width, kept) => {
  seed({ sidebarWidth: width, sessionPanelOpen, sidebarView: 'automations' }, 7);
  const fresh = await reloadStore();
  expect(fresh.getState()).toMatchObject({ sidebarWidth: kept, sidebarView: 'automations' });
  expect(fresh.getState().sessionPanelOpen).toBe(expected);
});

it.each([
  [4, { sessionPanelSections: { context: false }, sessionPanelCollapsed: false }],
  [5, { sessionPanelOpen: { tasks: true, session: false }, sessionPanelSections: {} }],
  [1, { sessionPanelSections: { launch: true }, sessionPanelCollapsed: true }],
])('a v%i payload with a card left open collapses through to an open panel', async (version, state) => {
  seed({ sidebarWidth: 300, ...state }, version);
  expect((await reloadStore()).getState()).toMatchObject({
    sidebarWidth: 356,
    sessionPanelOpen: true,
    dontWarnOnTuningChange: false,
  });
});

it('v10 → v11 gives the sidebar the rail’s column, once, and leaves the rest alone', async () => {
  const rest = { sidebarView: 'tasks', sessionPanelOpen: false, sessionPanelSections: {} };
  seed({ sidebarWidth: 300, ...rest }, 10);
  expect((await reloadStore()).getState()).toMatchObject({ sidebarWidth: 356, ...rest });
  seed({ sidebarWidth: 356, ...rest }, 11);
  expect((await reloadStore()).getState()).toMatchObject({ sidebarWidth: 356, ...rest });
});

it('keeps a v1 tuning-warning opt-out and a v8 dragged transcript width', async () => {
  seed({ sidebarWidth: 300, dontWarnOnTuningChange: true }, 1);
  expect((await reloadStore()).getState().dontWarnOnTuningChange).toBe(true);
  seed({ transcriptWidth: 900, dontConfirmProviderSwitch: true }, 8);
  expect((await reloadStore()).getState().transcriptWidth).toBe(900);
  seed({ transcriptWidth: 680 }, 8);
  expect((await reloadStore()).getState().transcriptWidth).toBe(780);
});

it.each([
  ['saved preferences that predate the setting', {}, false],
  ['a saved choice to show them, from before the setting moved', { showRunningSteps: true }, true],
])('stores the migrated running-steps choice as it loads: %s', async (_what, stored, shown) => {
  seed(stored, 9);
  expect((await reloadStore()).getState().showRunningSteps).toBe(shown);
  expect(written()).toMatchObject({ version: 11, state: { showRunningSteps: shown } });
});

it.each([
  ['current preferences without it', {}, false],
  ['a saved choice to show them', { showRunningSteps: true }, true],
  ['a saved choice to group them', { showRunningSteps: false }, false],
])('groups running steps unless the viewer chose to show them: %s', async (_what, stored, shown) => {
  seed(stored, 10);
  const store = await reloadStore();
  expect(store.getState().showRunningSteps).toBe(shown);
  store.getState().setSidebarWidth(330);
  expect(written()).toMatchObject({ version: 11, state: { showRunningSteps: shown } });
});

it.each([
  [{ transcriptMode: 'verbose' }, 'open'],
  [{ transcriptMode: 'compact' }, 'fold'],
  [{}, 'fold'],
  [{ transcriptMode: 'verbose', finishedWork: 'fold' }, 'fold'],
  [{ transcriptMode: 'compact', finishedWork: 'open' }, 'open'],
])('carries the retired transcript mode over: %o starts on %s', async (stored, finishedWork) => {
  seed({ ...savedPreferences, ...stored }, 7);
  const store = await reloadStore();
  expect(store.getState()).toMatchObject({
    ...savedPreferences,
    sidebarWidth: 376,
    finishedWork,
    openLinksIn: 'workspace',
  });
  expect(store.getState()).not.toHaveProperty('transcriptMode');
  store.getState().setSidebarWidth(330);
  expect(written().state).toMatchObject({ finishedWork });
  expect(written().state).not.toHaveProperty('transcriptMode');
  expect((await reloadStore()).getState()).toMatchObject({ finishedWork });
});

it.each(['invalid', '', null, { mode: 'open' }, ['open'], false, 0])(
  'sanitizes %j while retaining other preferences',
  async (value) => {
    seed(
      { ...savedPreferences, transcriptMode: value, finishedWork: value, openLinksIn: value, showRunningSteps: value },
      8,
    );
    const store = await reloadStore();
    store.getState().setSidebarWidth(330);
    expect(written().state).toEqual({
      ...savedPreferences,
      sidebarWidth: 330,
      showMentionedFiles: false,
      showRunningSteps: false,
      finishedWork: 'fold',
      openLinksIn: 'workspace',
    });
  },
);
