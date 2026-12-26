// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { useAutomationsNav } from '@/features/automations/data/use-automations-nav';
import { EMPTY_LIBRARY } from '@/features/automations/data/library-cache';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { setProjectBranch, useProjectBranches } from '@/features/chat/composer/strips/project-branches';
import { sessionListEpoch, useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useSkillsNonce } from '@/features/skills/use-skills-revalidation';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { applyProviderQuota, useQuotaStore } from '@/store/quota';
import { useSandboxStore } from '@/store/sandbox';
import { useSessionFilters } from '@/store/session-filters';
import { useSettingsStore } from '@/store/settings';
import { resetDaemonScopedStores } from '../reset-daemon-scoped-stores';

/** [what, how to read it, what a fresh daemon starts from] */
const STATE: [string, () => unknown, unknown][] = [
  ['file bases', () => useActiveBasesStore.getState().bases, {}],
  ['launch scope', () => useActiveBasesStore.getState().scopeKey, null],
  ['preview captures', () => useSandboxStore.getState().captures, []],
  ['process statuses', () => useSandboxStore.getState().processStatuses, {}],
  ['process logs', () => useSandboxStore.getState().logsOutput, []],
  ['launch configs', () => useSandboxStore.getState().selectedConfigByScope, {}],
  ['last process', () => useSandboxStore.getState().lastStartedProcess, null],
  ['providers', () => useSettingsStore.getState().providers, {}],
  ['settings provider', () => useSettingsStore.getState().selectedProvider, null],
  ['general settings', () => useSettingsStore.getState().general, GENERAL_DEFAULTS],
  ['settings loading', () => useSettingsStore.getState().loading, true],
  ['tag filter', () => useSessionFilters.getState().selectedTags, new Set()],
  ['synthetic filter', () => useSessionFilters.getState().selectedSynthetic, new Set()],
  ['quota', () => useQuotaStore.getState().byId, {}],
  ['composer segments', () => useComposerSegments.getState().byThread, {}],
  ['draft content', () => useDraftContent.getState().byThread, {}],
  ['project branches', () => useProjectBranches.getState().byProject, {}],
  ['session list loaded', () => useSessionListLoadState.getState().loaded, false],
  ['session list failed', () => useSessionListLoadState.getState().failed, false],
  ['automations', () => useAutomationsStore.getState().libraries, {}],
  ['run revisions', () => useAutomationsStore.getState().runRevisions, {}],
  ['run questions', () => useAutomationsStore.getState().interactions, []],
  ['waiting agents', () => useAutomationsStore.getState().waitingAgents, {}],
  ['automation actions', () => useAutomationsStore.getState().catalog, []],
  ['automation logins', () => useAutomationsStore.getState().credentials, []],
  ['open automation', () => useAutomationsNav.getState().detailsAutomationId, null],
  ['open run', () => useAutomationsNav.getState().selectedRunId, null],
  ['open editor', () => useAutomationsNav.getState().editorTarget, null],
  ['webhooks to connect', () => useAutomationsNav.getState().webhooksToConnect, []],
];
const FRESH = Object.fromEntries(STATE.map(([name, , fresh]) => [name, fresh]));
const read = () => Object.fromEntries(STATE.map(([name, get]) => [name, get()]));

function fillFromOtherDaemon() {
  useActiveBasesStore.getState().setActiveBases({ worktreePath: '/projects/app' }, 'p1:/projects/app');
  const sandbox = useSandboxStore.getState();
  sandbox.addCapture({ type: 'screenshot', imageDataUrl: 'data:image/png;base64,A' });
  sandbox.setProcessStatus('p1:/projects/app', 'web', 'running');
  sandbox.appendLog('p1:/projects/app', 'web', 'started', 'stdout');
  sandbox.setSelectedConfig('p1:/projects/app', 'dev');
  sandbox.setLastStartedProcess('web');
  useSettingsStore.setState({ providers: { claude: {} }, selectedProvider: 'claude', loading: false });
  useSettingsStore.getState().patchGeneral({ worktreeDir: 'elsewhere' });
  useSessionFilters.setState({
    selectedTags: new Set(['tag-a']),
    selectedSynthetic: new Set(['has-pr']),
  });
  applyProviderQuota('claude', { status: 'ok', observedAt: 1, modelWindows: [] });
  useComposerSegments.getState().append('t1', { quote: 'Q1', liveText: 'intro' });
  useDraftContent
    .getState()
    .add('t1', [{ kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,A', note: '' }]);
  setProjectBranch('p1', 'main');
  useSessionListLoadState.setState({ loaded: true, failed: true });
  useAutomationsStore.setState({
    libraries: { all: EMPTY_LIBRARY },
    runRevisions: { r1: 1 },
    interactions: [{ id: 'i1' } as never],
    waitingAgents: { c1: 'r1' },
    catalog: [{ id: 'run_command' } as never],
    credentials: ['GitHub'],
  });
  useAutomationsNav.getState().closeEditorToConnect('a1', ['t1']);
  useAutomationsNav.getState().selectRun('r1');
  useAutomationsNav.getState().openEditor({ mode: 'edit', automationId: 'a1' });
}

it('leaves nothing of the previous daemon in the shared stores', () => {
  const skillsNonce = renderHook(useSkillsNonce).result;
  act(resetDaemonScopedStores);
  const before = { epoch: sessionListEpoch(), skills: skillsNonce.current };

  act(fillFromOtherDaemon);
  const stale = read();
  for (const [name, , fresh] of STATE) expect(stale[name], name).not.toEqual(fresh);

  act(resetDaemonScopedStores);
  expect(read()).toEqual(FRESH);
  // Both only count up: a value seen before would hide the switch from its readers.
  expect(sessionListEpoch()).toBeGreaterThan(before.epoch);
  expect(skillsNonce.current).toBeGreaterThan(before.skills);
});
