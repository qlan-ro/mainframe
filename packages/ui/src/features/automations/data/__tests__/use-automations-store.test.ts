// @vitest-environment jsdom
/** The scope-keyed library cache: one entry per `projectId | 'all'`, and neither a load nor a patch of one evicts another. */
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AutomationInteractionSummary, AutomationRunSummary, AutomationSummary } from '../../contract';
import type { AutomationsGateway } from '../gateway';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { EMPTY_LIBRARY, type LibraryEntry } from '../library-cache';
import { useAutomationsLibrary } from '../use-automations-library';
import { resetAutomationsStore, selectLibrary, selectRunById, useAutomationsStore } from '../use-automations-store';
import { createFakeGateway } from './fake-gateway';

const definition = (id: string, projectId: string | null = null): AutomationSummary => ({
  id,
  name: id,
  scope: projectId == null ? 'global' : 'project',
  projectId,
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
});
const run = (id: string, automationId: string, startedAt = 1): AutomationRunSummary => ({
  id,
  automationId,
  status: 'running',
  trigger: { kind: 'manual' },
  startedAt,
  finishedAt: null,
  error: null,
});

const store = () => useAutomationsStore.getState();
const entry = (scope: string) => selectLibrary(scope)(store());
const names = (scope: string) => entry(scope).definitions.map((d) => d.name);
const serve = (overrides: Partial<AutomationsGateway>) => store().setGateway(createFakeGateway(overrides));
const loaded = (definitions: AutomationSummary[] = []): LibraryEntry => ({ ...EMPTY_LIBRARY, definitions });

/** A response the test lands by hand, after a newer one. */
function slowResponse<T>(value: T) {
  let land = () => {};
  const response = new Promise<T>((resolve) => (land = () => resolve(value)));
  return { response, land };
}

beforeEach(() => {
  useAutomationsStore.setState({ libraries: {}, runRevisions: {}, interactions: [], catalog: [], credentials: [] });
});

it('loads the scope a surface asks for, and keeps it when the surface switches scope', async () => {
  serve({
    listAutomations: async (projectId) => [definition(projectId ?? 'global', projectId)],
    listRuns: async (id) => [run('older', id, 1), run('newer', id, 2)],
    listActions: async () => [{ id: 'run_command' } as never],
    listCredentialLabels: async () => ['github'],
  });
  const { result, rerender } = renderHook(({ projectId }) => useAutomationsLibrary(projectId), {
    initialProps: { projectId: 'proj-a' as string | null },
  });
  await waitFor(() =>
    expect(result.current).toMatchObject({
      definitions: [{ id: 'proj-a' }],
      runs: [{ id: 'newer' }, { id: 'older' }],
      loading: false,
      error: null,
    }),
  );
  expect(store()).toMatchObject({ catalog: [{ id: 'run_command' }], credentials: ['github'] });

  rerender({ projectId: null });
  await waitFor(() => expect(result.current.definitions).toMatchObject([{ id: 'global' }]));
  expect(names('proj-a')).toEqual(['proj-a']);
});

it('keeps the loaded rows and the last error through a retry that fails, and then says why that one did', async () => {
  useAutomationsStore.setState({ libraries: { 'proj-a': { ...loaded([definition('a1')]), error: 'earlier' } } });
  let duringRetry: LibraryEntry | undefined;
  serve({
    listAutomations: async () => {
      duringRetry = entry('proj-a');
      throw new Error('boom');
    },
  });
  await store().loadLibrary('proj-a');
  expect(duringRetry).toMatchObject({ definitions: [{ id: 'a1' }], loading: true, error: 'earlier' });
  expect(entry('proj-a')).toMatchObject({ definitions: [{ id: 'a1' }], loading: false, error: 'boom' });
});

it('reports a run-history failure instead of showing an empty history', async () => {
  serve({
    listAutomations: async () => [definition('a1')],
    listRuns: async () => {
      throw new Error('run history unavailable');
    },
  });
  await store().loadLibrary(null);
  expect(entry('all')).toMatchObject({
    definitions: [{ id: 'a1' }],
    loading: false,
    error: 'run history unavailable',
  });
});

it('a stale library response never overwrites a newer load of its scope, whatever other scopes load', async () => {
  const stale = slowResponse([definition('stale')]);
  const responses = [stale.response, [definition('fresh')], [definition('other')]];
  serve({ listAutomations: async () => responses.shift()! });

  const overtaken = store().loadLibrary('proj-a');
  const newer = store().loadLibrary('proj-a');
  await Promise.all([newer, store().loadLibrary('proj-b')]);
  stale.land();
  await overtaken;

  expect(names('proj-a')).toEqual(['fresh']);
  expect(names('proj-b')).toEqual(['other']);
});

it('a stale interactions response never overwrites a newer one', async () => {
  const stale = slowResponse([{ id: 'stale' } as AutomationInteractionSummary]);
  const responses = [stale.response, [{ id: 'fresh' } as AutomationInteractionSummary]];
  serve({ listInteractions: async () => responses.shift()! });

  const overtaken = store().loadInteractions();
  await store().loadInteractions();
  stale.land();
  await overtaken;

  expect(store().interactions).toEqual([{ id: 'fresh' }]);
});

it('a definition patch lands in every loaded scope it belongs to', () => {
  useAutomationsStore.setState({ libraries: { 'proj-a': loaded(), 'proj-b': loaded(), all: loaded() } });
  const held = () => ({ a: names('proj-a'), b: names('proj-b'), all: names('all') });

  store().patchDefinition(definition('mine', 'proj-a'));
  store().patchDefinition(definition('shared', null));
  expect(held()).toEqual({ a: ['mine', 'shared'], b: ['shared'], all: ['mine', 'shared'] });

  store().patchDefinition({ ...definition('mine', 'proj-a'), name: 'renamed' });
  expect(held()).toEqual({ a: ['renamed', 'shared'], b: ['shared'], all: ['renamed', 'shared'] });

  store().removeDefinition('shared');
  expect(held()).toEqual({ a: ['renamed'], b: [], all: ['renamed'] });
});

it('a run patch lands in every scope holding its automation, and each applied one bumps the revision once', () => {
  useAutomationsStore.setState({
    libraries: { 'proj-b': loaded(), 'proj-a': loaded([definition('a1')]), all: loaded([definition('a1')]) },
  });
  const r1 = run('r1', 'a1');
  store().patchRun(r1);
  expect([entry('proj-a').runs, entry('all').runs, entry('proj-b').runs]).toEqual([[r1], [r1], []]);
  expect(selectRunById('r1')(store())).toEqual(r1);
  expect(store().runRevisions).toEqual({ r1: 1 });

  store().patchRun({ ...r1 });
  store().patchRun(run('r2', 'not-loaded'));
  expect(store().runRevisions).toEqual({ r1: 2 });
});

// Seen live: a 2 ms run's `succeeded` event lands before the 202 response, whose `running` body then stuck the view on "Running".
it('a finished run never goes back to running, but a later terminal update still applies', () => {
  useAutomationsStore.setState({ libraries: { all: loaded([definition('a1')]) } });
  const done: AutomationRunSummary = { ...run('r1', 'a1'), status: 'succeeded', finishedAt: 3 };
  store().patchRun(done);
  store().patchRun(run('r1', 'a1'));
  expect(entry('all').runs).toEqual([done]);
  expect(store().runRevisions).toEqual({ r1: 1 });

  const failed: AutomationRunSummary = { ...done, status: 'failed', error: 'boom' };
  store().patchRun(failed);
  expect(entry('all').runs).toEqual([failed]);
});

it('a credential label is stored once, and only the named one is removed', () => {
  for (const label of ['GitHub', 'GitHub', 'Notion']) store().addCredential(label);
  expect(store().credentials).toEqual(['GitHub', 'Notion']);
  store().removeCredential('GitHub');
  expect(store().credentials).toEqual(['Notion']);
});

it('a late answer to a refresh of the next runs never undoes a newer change', async () => {
  useAutomationsStore.setState({ libraries: { all: { ...loaded([definition('a1')]), loadedAt: 1 } } });
  const stale = slowResponse([definition('a1')]);
  serve({ listAutomations: async () => stale.response });
  const refresh = store().refreshDefinitions();
  store().patchDefinition({ ...definition('a1'), enabled: false });
  stale.land();
  await refresh;
  expect(entry('all').definitions).toMatchObject([{ id: 'a1', enabled: false }]);
});

it('a refresh after a first load that failed reads the run histories too', async () => {
  const listAutomations = vi.fn<AutomationsGateway['listAutomations']>();
  listAutomations.mockRejectedValueOnce(new Error('Daemon is down')).mockResolvedValue([definition('a1')]);
  serve({ listAutomations, listRuns: async (id) => [run('r1', id)] });
  await store().loadLibrary(null);
  expect(entry('all').error).toBe('Daemon is down');
  await store().refreshDefinitions();
  expect(entry('all')).toMatchObject({ error: null, definitions: [{ id: 'a1' }], runs: [{ id: 'r1' }] });
});

it('drops what the previous worker answers after a switch', async () => {
  const automations = slowResponse([definition('old')]);
  const questions = slowResponse([{ id: 'old' } as AutomationInteractionSummary]);
  serve({ listAutomations: async () => automations.response, listInteractions: async () => questions.response });
  const loads = [store().loadLibrary(null), store().loadInteractions()];
  resetAutomationsStore();
  automations.land();
  questions.land();
  await Promise.all(loads);
  expect(store().libraries).toEqual({});
  expect(store().interactions).toEqual([]);
});

it('drops the answer to an on/off change or a new run that comes after a switch to another worker', async () => {
  const local = buildLocalTarget(0);
  const changed = slowResponse(definition('old'));
  const started = slowResponse(run('r1', 'old'));
  serve({ setEnabled: async () => changed.response, startRun: async () => started.response });
  const answers = Promise.all([store().setEnabled('old', false), store().startRun('old')]);
  try {
    setActiveDaemon({ ...local, id: 'other-worker' });
    resetAutomationsStore();
    useAutomationsStore.setState({ libraries: { all: loaded([definition('new')]) } });
    changed.land();
    started.land();
    expect((await answers)[1]).toBeNull();
    expect(names('all')).toEqual(['new']);
  } finally {
    setActiveDaemon(local);
  }
});
