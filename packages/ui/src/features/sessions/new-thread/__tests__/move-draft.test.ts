// @vitest-environment jsdom
/** A draft moved by the pickers (C14): what stays, what goes, what the toast says, and its Undo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
const create = vi.hoisted(() => ({ isCreatePending: vi.fn(() => false), abandonCreateForLocal: vi.fn() }));
vi.mock('../../runtime/new-thread-coordinator', () => create);
const adopted = vi.hoisted(() => vi.fn(() => false));
vi.mock('../../runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { get: () => ({ hasRemoteId: adopted }) },
}));

import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { sessionReferencesFor, useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { useProjectsStore } from '@/store/projects';
import { getDraftConfig, patchDraftConfig, setDraftConfig, type DraftCfg } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { endDraftGenerations } from '../draft-generation';
import { moveDraft } from '../move-draft';
import { rescopeNewThreadDraft, resetNewThreadDraft } from '../reset-new-thread-draft';

const ID = '__LOCALID_1';
const ATLAS: DraftCfg = { projectId: 'atlas', adapterId: 'claude', model: 'opus' };
const BEACON: DraftCfg = { projectId: 'beacon', adapterId: 'claude', model: 'opus' };
const CAPTURE = { kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,A', note: 'c' } as const;
const CODE = { kind: 'code', filePath: 'a.ts', startLine: 1, endLine: 1, lineContent: 'a', note: 'n' } as const;

const items = () => draftItemsOf(ID).map(({ note }) => note);
const move = (to: DraftCfg) => moveDraft(ID, getDraftConfig(ID), to, () => setDraftConfig(ID, to));
const lastToast = () =>
  toast.info.mock.lastCall as [
    string,
    { description: string; duration: number; action: { label: string; onClick: () => void } },
  ];
const undo = () => lastToast()[1].action.onClick();

beforeEach(() => {
  vi.clearAllMocks();
  endDraftGenerations();
  create.isCreatePending.mockReturnValue(false);
  adopted.mockReturnValue(false);
  useDraftContent.setState({ byThread: {} });
  useComposerSegments.setState({ byThread: {} });
  useSessionReferences.setState({ byThread: {} });
  useProjectsStore.setState({
    projects: [
      { id: 'atlas', name: 'atlas-web', path: '/p/atlas' },
      { id: 'beacon', name: 'beacon', path: '/p/beacon' },
    ] as never,
  });
  setDraftConfig(ID, ATLAS);
});

it('leaves what belongs to the old project, says so, and Undo restores it', () => {
  useComposerSegments.getState().append(ID, { quote: 'quoted', liveText: 'prose' });
  const quotes = useComposerSegments.getState().byThread[ID];
  move(BEACON);
  move(ATLAS);
  expect(toast.info).not.toHaveBeenCalled();

  useDraftContent.getState().add(ID, [CAPTURE, CODE]);
  useSessionReferences.getState().record(ID, 'Prior', '/logs/prior.jsonl');
  move(BEACON);
  expect(items()).toEqual([]);
  expect(sessionReferencesFor(ID).size).toBe(0);
  expect(useComposerSegments.getState().byThread[ID]).toBe(quotes);
  expect(lastToast()[1].description).toBe('Removed 1 capture, 1 code note and 1 session mention from atlas-web');
  expect(lastToast()[1].duration).toBeGreaterThan(10_000);

  undo();
  expect(getDraftConfig(ID)).toEqual(ATLAS);
  expect(useNewThreadReady.getState().isReady(ID)).toBe(true);
  expect(items()).toEqual(['c', 'n']);
  expect(Object.fromEntries(sessionReferencesFor(ID))).toEqual({ Prior: '/logs/prior.jsonl' });
  expect(toast.info).toHaveBeenCalledTimes(1);
});

const NEW_WORKTREE = { pendingWorktree: { baseBranch: 'main', branchName: 's-1' } };
const FROM_ATLAS = 'Removed 1 code note from atlas-web';

it.each<[string, Partial<DraftCfg> | undefined, Partial<DraftCfg>, string | undefined]>([
  ['another project', {}, { projectId: 'beacon' }, FROM_ATLAS],
  ['no project', {}, { projectId: null }, FROM_ATLAS],
  ['a project, from none', { projectId: null }, {}, 'Removed 1 code note'],
  ['into a worktree', {}, { worktreePath: '/w/x' }, FROM_ATLAS],
  ['another linked folder', {}, { boundProjectPath: '/p/brochures' }, FROM_ATLAS],
  ['back from a linked folder', { boundProjectPath: '/p/brochures' }, {}, 'Removed 1 code note from brochures'],
  ['out of a worktree', { worktreePath: '/w/x', branchName: 'feat/x' }, {}, 'Removed 1 code note from feat/x'],
  ['out of a detached worktree', { worktreePath: '/w/detached' }, {}, 'Removed 1 code note from detached'],
  ['another worktree', { worktreePath: '/w/x' }, { worktreePath: '/w/y' }, 'Removed 1 code note from x'],
  ['a new worktree', {}, NEW_WORKTREE, FROM_ATLAS],
  ['not: that worktree’s name', NEW_WORKTREE, { pendingWorktree: { baseBranch: 'dev', branchName: 's-2' } }, undefined],
  ['not: the project’s own folder, spelled out', {}, { boundProjectPath: '/p/atlas' }, undefined],
  ['not: a temporary session', {}, { temporary: true }, undefined],
  ['not: the model', {}, { model: 'sonnet' }, undefined],
  ['not: the same project again', {}, {}, undefined],
  ['not: a setup that loads late', undefined, { projectId: 'beacon' }, undefined],
])('counts as a move: %s', (_what, from, to, says) => {
  useDraftContent.getState().add(ID, [CODE]);
  const next = { ...ATLAS, ...to };
  moveDraft(ID, from && { ...ATLAS, ...from }, next, () => setDraftConfig(ID, next));
  expect(items()).toEqual(says ? [] : ['n']);
  expect(toast.info.mock.calls.map(([, { description }]) => description)).toEqual(says ? [says] : []);
});

describe('Undo', () => {
  it('ends the other project’s setup, still loading', () => {
    useDraftContent.getState().add(ID, [CODE]);
    moveDraft(ID, ATLAS, BEACON, () => rescopeNewThreadDraft(ID));
    useNewThreadReady.getState().beginInitialization(ID, vi.fn());
    const { attempt } = useNewThreadReady.getState().getInitialization(ID);
    undo();
    expect(useNewThreadReady.getState().completeInitialization(ID, attempt!)).toBe(false);
    expect(getDraftConfig(ID)).toEqual(ATLAS);
  });

  it('leaves behind what was added in the other project, and says that too', () => {
    useDraftContent.getState().add(ID, [CODE]);
    move(BEACON);
    useDraftContent.getState().add(ID, [{ ...CAPTURE, note: 'beacon’s' }]);
    undo();
    expect(items()).toEqual(['n']);
    expect(lastToast()[1].description).toBe('Removed 1 capture from beacon');
    undo();
    expect(items()).toEqual(['beacon’s']);
    expect(getDraftConfig(ID)).toEqual(BEACON);
  });

  it.each<[string, Partial<DraftCfg>]>([
    ['into an existing worktree', { pendingWorktree: undefined, worktreePath: '/w/x', branchName: 'feat/x' }],
    ['to another name for the new worktree', { pendingWorktree: { baseBranch: 'main', branchName: 's-2' } }],
  ])('still works after a second step that removes nothing: %s', (_what, second) => {
    useDraftContent.getState().add(ID, [CODE]);
    move({ ...ATLAS, ...NEW_WORKTREE });
    move({ ...ATLAS, ...NEW_WORKTREE, ...second });
    expect(toast.info).toHaveBeenCalledTimes(1);
    undo();
    expect(items()).toEqual(['n']);
    expect(getDraftConfig(ID)).toMatchObject({ worktreePath: undefined, pendingWorktree: undefined });
    undo();
    expect(items()).toEqual(['n']);
  });

  it('keeps what else was chosen since, in the same project', () => {
    useDraftContent.getState().add(ID, [CODE]);
    move({ ...ATLAS, worktreePath: '/w/x', branchName: 'feat/x' });
    patchDraftConfig(ID, { model: 'sonnet' });
    undo();
    expect(getDraftConfig(ID)).toMatchObject({ projectId: 'atlas', model: 'sonnet', worktreePath: undefined });
    expect(items()).toEqual(['n']);
  });

  it.each([
    ['is being sent', () => create.isCreatePending.mockReturnValue(true)],
    ['became a session', () => adopted.mockReturnValue(true)],
    ['was replaced by a new one', () => resetNewThreadDraft(ID)],
    ['ended with its daemon', () => endDraftGenerations()],
  ])('does nothing once the draft %s', (_what, end) => {
    useDraftContent.getState().add(ID, [CODE]);
    move(BEACON);
    end();
    const config = getDraftConfig(ID);
    undo();
    expect(items()).toEqual([]);
    expect(getDraftConfig(ID)).toEqual(config);
    expect(toast.info).toHaveBeenLastCalledWith('Nothing to undo', expect.anything());
  });
});
