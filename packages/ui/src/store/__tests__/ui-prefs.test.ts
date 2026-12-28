// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'mf:ui-prefs';

async function reloadStore() {
  vi.resetModules();
  const { useUiPrefs } = await import('../ui-prefs');
  await useUiPrefs.persist.rehydrate();
  return useUiPrefs;
}

const written = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!).state;

beforeEach(() => localStorage.clear());

it('starts on the declared defaults', async () => {
  expect((await reloadStore()).getState()).toMatchObject({
    showRunningSteps: false,
    showMentionedFiles: false,
    finishedWork: 'fold',
    openLinksIn: 'workspace',
    enterWhileRunning: 'queue',
    activityStripCollapsed: false,
    transcriptWidth: 780,
    sessionPanelOpen: true,
  });
});

it('persists every chosen preference and restores it in a fresh module', async () => {
  const s = (await reloadStore()).getState();
  s.setShowRunningSteps(false);
  s.setShowMentionedFiles(true);
  s.setFinishedWork('open');
  s.setOpenLinksIn('browser');
  s.setEnterWhileRunning('steer');
  s.setChipComposer(true);
  s.setHistoryTurns(24);
  s.setTranscriptScroller('shadcn');
  s.setActivityStripCollapsed(true);
  s.setTranscriptWidth(1000.4);
  s.setSidebarView('tasks');
  s.dismissTuningChangeWarning();
  s.setSessionPanelOpen(false);
  s.toggleSessionPanelSection('plan');
  s.setDialogSize('settings', { width: 900, height: 700 });
  const chosen = {
    showRunningSteps: false,
    showMentionedFiles: true,
    finishedWork: 'open',
    openLinksIn: 'browser',
    enterWhileRunning: 'steer',
    chipComposer: true,
    historyTurns: 24,
    transcriptScroller: 'shadcn',
    activityStripCollapsed: true,
    transcriptWidth: 1000,
    sidebarView: 'tasks',
    dontWarnOnTuningChange: true,
    sessionPanelOpen: false,
    sessionPanelSections: { plan: true },
    dialogSizes: { settings: { width: 900, height: 700 } },
  };
  expect(written()).toMatchObject(chosen);
  expect((await reloadStore()).getState()).toMatchObject({ ...chosen, showRunningSteps: true });
});

const clamped = {
  historyTurns: 'setHistoryTurns',
  transcriptWidth: 'setTranscriptWidth',
  sidebarWidth: 'setSidebarWidth',
} as const;
it.each<[keyof typeof clamped, number, number]>([
  ['historyTurns', 0, 2],
  ['historyTurns', 1, 2],
  ['historyTurns', 51, 50],
  ['historyTurns', 7.6, 8],
  ['historyTurns', Number.NaN, 10],
  ['transcriptWidth', 100, 480],
  ['transcriptWidth', 5000, 1600],
  ['sidebarWidth', 99999, 536],
])('clamps a %s of %j to %j', async (field, value, expected) => {
  const store = await reloadStore();
  store.getState()[clamped[field]](value);
  expect(store.getState()[field]).toBe(expected);
});

it.each([
  [
    {
      chipComposer: 1,
      plainTranscript: false,
      historyTurns: 'many',
      enterWhileRunning: 'later',
      activityStripCollapsed: 'true',
      transcriptWidth: '900',
      sidebarView: 'kanban',
      sessionPanelHiddenSections: ['tasks', 'gone'],
      showRunningSteps: 'true',
    },
    { historyTurns: 10, transcriptWidth: 780, sessionPanelHiddenSections: ['tasks'] },
  ],
  [
    {
      chipComposer: 'yes',
      historyTurns: 400,
      enterWhileRunning: { mode: 'steer' },
      transcriptWidth: 10,
      showRunningSteps: 1,
    },
    { historyTurns: 50, transcriptWidth: 480 },
  ],
  [
    {
      chipComposer: null,
      historyTurns: null,
      enterWhileRunning: 1,
      activityStripCollapsed: 1,
      transcriptWidth: 9000,
      showRunningSteps: null,
    },
    { historyTurns: 10, transcriptWidth: 1600 },
  ],
])('reads corrupt stored values %j as the defaults', async (stored, expected) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: stored, version: 10 }));
  expect((await reloadStore()).getState()).toMatchObject({
    chipComposer: false,
    showRunningSteps: false,
    enterWhileRunning: 'queue',
    activityStripCollapsed: false,
    transcriptScroller: 'plain',
    sidebarView: 'chats',
    ...expected,
  });
});

it('toggles the session panel and its sections back and forth', async () => {
  const store = await reloadStore();
  const { toggleSessionPanel, toggleSessionPanelSection, setSessionPanelSectionShown } = store.getState();
  toggleSessionPanel();
  expect(store.getState().sessionPanelOpen).toBe(false);
  toggleSessionPanel();
  expect(store.getState().sessionPanelOpen).toBe(true);
  toggleSessionPanelSection('plan');
  toggleSessionPanelSection('plan');
  toggleSessionPanelSection('context');
  expect(store.getState().sessionPanelSections).toEqual({ plan: false, context: false });
  setSessionPanelSectionShown('launch', false);
  setSessionPanelSectionShown('launch', false);
  expect(store.getState().sessionPanelHiddenSections).toEqual(['launch']);
  setSessionPanelSectionShown('launch', true);
  expect(store.getState().sessionPanelHiddenSections).toEqual([]);
});

it('stores dialog sizes per key without touching siblings', async () => {
  const store = await reloadStore();
  store.getState().setDialogSize('settings', { width: 900, height: 700 });
  store.getState().setDialogSize('review', { width: 1200, height: 880 });
  expect(store.getState().dialogSizes).toEqual({
    settings: { width: 900, height: 700 },
    review: { width: 1200, height: 880 },
  });
});
