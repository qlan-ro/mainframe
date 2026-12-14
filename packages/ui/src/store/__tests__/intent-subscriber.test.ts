// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emitSurfaceIntent } from '../surface-intents';
import { useLayoutStore } from '../layout';
import { editorViewKey, useEditorStore } from '../editor';
import { useFilesStore } from '../files';
import { useActiveBasesStore } from '../active-bases-store';
import { subscribeToFileIntents } from '../intent-subscriber';
import { useOverlaysStore } from '../overlays';
import { useSettingsStore } from '../settings';
import { useUiPrefs } from '../ui-prefs';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from '../workspace-files-panel';

const WORKTREE = '/Users/dev/myapp/.worktrees/feat-wt';
const PROJECT = '/Users/dev/myapp';

const isWorkspaceActive = () => useLayoutStore.getState().layout.top.includes('workspace');
const tabs = () => useLayoutStore.getState().run?.panes.flatMap((p) => p.tabs) ?? [];
const activeTabId = () => useLayoutStore.getState().run?.panes[0]?.active ?? null;
const isFilesPanelOpen = () =>
  isWorkspaceFilesPanelOpen(useWorkspaceFilesPanel.getState().openByScope, useActiveBasesStore.getState().scopeKey);
const emit = emitSurfaceIntent;

let unsub: () => void;
beforeEach(() => {
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
  useEditorStore.setState({ revealTargets: new Map() });
  useFilesStore.setState({ revealTarget: null });
  useActiveBasesStore.setState({ bases: {}, scopeKey: null });
  useWorkspaceFilesPanel.setState({ openByScope: {} });
  useOverlaysStore.setState({ paletteOpen: false, findInPath: null, reviewOpen: false });
  unsub = subscribeToFileIntents();
});
afterEach(() => unsub());

describe('open-file', () => {
  it.each(['report.HtMl', 'report.HTM'])('keeps saved %s beside its source in each root', (name) => {
    useActiveBasesStore.setState({ bases: { worktreePath: WORKTREE, projectPath: PROJECT }, scopeKey: 'worktree' });
    const main = PROJECT + '/' + name;
    emit({ type: 'open-file', path: name });
    const first = activeTabId();
    emit({ type: 'open-file', path: main });
    emit({ type: 'open-file', path: name, source: true });
    const source = activeTabId();
    emit({ type: 'open-file', path: main, line: 3, character: 2 });
    emit({ type: 'open-file', path: WORKTREE + '/' + name, line: 0 });
    expect(activeTabId()).toBe(source);
    emit({ type: 'open-file', path: 'file://' + WORKTREE + '/' + name });
    expect(activeTabId()).toBe(first);
    expect(tabs().map((tab) => [tab.kind, tab.path, tab.mode])).toEqual([
      ['html', name, 'permanent'],
      ['html', main, 'permanent'],
      ['code', name, 'permanent'],
      ['code', main, 'permanent'],
    ]);
    emit({ type: 'open-diff', path: name });
    expect(tabs().find((tab) => tab.id === activeTabId())?.kind).toBe('diff');
    emit({ type: 'open-file', path: 'logo.svg' });
    expect(tabs().find((tab) => tab.id === activeTabId())?.kind).toBe('viewer');
    expect(isFilesPanelOpen()).toBe(false);
  });

  it('opens a preview tab, reuses the preview slot, and promotes in place on a permanent open', () => {
    emit({ type: 'open-file', path: '/src/a.ts' });
    const first = tabs()[0]!;
    expect(first).toMatchObject({ path: '/src/a.ts', mode: 'preview', scopeKey: undefined });
    expect(useEditorStore.getState().getRevealTarget(editorViewKey('/src/a.ts', null))).toBeUndefined();
    expect(activeTabId()).toBe(first.id);
    expect(isWorkspaceActive()).toBe(true);

    emit({ type: 'open-file', path: '/src/a.ts' });
    expect(tabs().map((t) => t.id)).toEqual([first.id]);

    emit({ type: 'open-file', path: '/src/b.ts' });
    emit({ type: 'open-file', path: '/src/c.ts', mode: 'permanent' });
    expect(tabs().map((t) => [t.path, t.mode])).toEqual([
      ['/src/b.ts', 'preview'],
      ['/src/c.ts', 'permanent'],
    ]);

    const previewId = tabs()[0]!.id;
    emit({ type: 'open-file', path: '/src/b.ts', mode: 'permanent' });
    expect(tabs()).toHaveLength(2);
    expect(tabs()[0]).toMatchObject({ id: previewId, mode: 'permanent' });
  });

  it('keeps main checkout links distinct from the same path in a nested worktree', () => {
    const worktreePath = '/r/.worktrees/x';
    useActiveBasesStore.setState({ bases: { projectPath: '/r', worktreePath }, scopeKey: 'p:' + worktreePath });
    const main = '/r/docs/a.md';
    emit({ type: 'open-file', path: 'docs/a.md', mode: 'permanent' });
    emit({ type: 'open-file', path: main, mode: 'permanent' });
    expect(tabs().map((tab) => tab.path)).toEqual(['docs/a.md', main]);
    const mainId = activeTabId();
    emit({ type: 'open-file', path: worktreePath + '/docs/a.md' });
    expect(activeTabId()).toBe(tabs()[0]!.id);
    emit({ type: 'open-file', path: 'file://' + main });
    expect(activeTabId()).toBe(mainId);
    expect(tabs()).toHaveLength(2);
  });

  it.each([
    ['relative', '././docs//./a.md', 'docs/a.md'],
    ['absolute', '/r//.worktrees/./x//docs/a.md', 'docs/a.md'],
    ['encoded URI', 'file:///r/.worktrees/x/docs/%2E//a.md', 'docs/a.md'],
    ['outside the worktree', '/r//docs/./a.md', '/r/docs/a.md'],
    ['relative parent', 'link//./../docs/a.md', 'link/../docs/a.md'],
    ['absolute parent', '/r/.worktrees/x/link/../docs/a.md', '/r/.worktrees/x/link/../docs/a.md'],
  ])('reuses one tab for equivalent spellings without resolving symlinks (%s)', (_, raw, expected) => {
    useActiveBasesStore.setState({ bases: { projectPath: '/r', worktreePath: '/r/.worktrees/x' } });
    emit({ type: 'open-file', path: raw, mode: 'permanent' });
    const first = activeTabId();
    emit({ type: 'open-file', path: expected, mode: 'permanent' });
    expect(tabs().map(({ id, path }) => ({ id, path }))).toEqual([{ id: first, path: expected }]);
  });

  it('stashes a reveal target when the intent carries a position', () => {
    emit({ type: 'open-file', path: '/src/lib.ts', line: 42, character: 7 });
    expect(useEditorStore.getState().getRevealTarget(editorViewKey('/src/lib.ts', null))).toEqual({
      line: 42,
      character: 7,
    });
  });

  it.each(['open-file', 'open-diff'] as const)('%s does not close the Files panel', (type) => {
    useWorkspaceFilesPanel.getState().setOpen(true);
    emit({ type, path: 'src/main.ts' });
    expect(isFilesPanelOpen()).toBe(true);
  });
});

describe('open-diff', () => {
  it('opens a diff tab, forwarding its sides, and honours a permanent mode', () => {
    emit({ type: 'open-diff', path: '/src/x.ts', original: 'before\n', modified: 'after\n' });
    expect(tabs()[0]).toMatchObject({ kind: 'diff', mode: 'preview', original: 'before\n', modified: 'after\n' });
    expect(activeTabId()).toBe(tabs()[0]!.id);
    expect(isWorkspaceActive()).toBe(true);

    emit({ type: 'open-diff', path: '/src/y.ts', mode: 'permanent' });
    const headVsWorking = tabs().find((t) => t.path === '/src/y.ts')!;
    expect(headVsWorking).toMatchObject({ kind: 'diff', mode: 'permanent' });
    expect(headVsWorking.original).toBeUndefined();
    expect(headVsWorking.modified).toBeUndefined();
  });
});

describe('F1 regression: every path flavor opens the same tab', () => {
  it.each([
    [
      'open-file',
      'an absolute worktree path',
      { worktreePath: WORKTREE, projectPath: PROJECT },
      `${WORKTREE}/src/a.ts`,
      'src/a.ts',
    ],
    [
      'open-file',
      'a file:// URI',
      { worktreePath: WORKTREE, projectPath: PROJECT },
      `file://${WORKTREE}/src/b.ts`,
      'src/b.ts',
    ],
    ['open-file', 'an absolute project path', { projectPath: PROJECT }, `${PROJECT}/lib/util.ts`, 'lib/util.ts'],
    [
      'open-file',
      'a path outside every base, kept absolute',
      { worktreePath: WORKTREE, projectPath: PROJECT },
      '/usr/local/share/system.ts',
      '/usr/local/share/system.ts',
    ],
    ['open-file', 'a relative path with no bases', {}, 'src/c.ts', 'src/c.ts'],
    [
      'open-diff',
      'an absolute worktree path',
      { worktreePath: WORKTREE, projectPath: PROJECT },
      `${WORKTREE}/src/x.ts`,
      'src/x.ts',
    ],
  ] as const)('%s: %s and its relative form', (type, _name, bases, raw, relative) => {
    useActiveBasesStore.setState({ bases });
    emit({ type, path: raw });
    emit({ type, path: relative });
    expect(tabs().map((t) => t.path)).toEqual([relative]);
  });
});

describe('reveal-file', () => {
  it('lights the workspace, opens the Files panel and stashes the base-relative target', () => {
    useActiveBasesStore.setState({ bases: { projectPath: PROJECT } });
    emit({ type: 'reveal-file', path: `${PROJECT}/src/index.ts` });
    expect(isWorkspaceActive()).toBe(true);
    expect(isFilesPanelOpen()).toBe(true);
    expect(useFilesStore.getState().revealTarget).toBe('src/index.ts');
    expect(tabs()).toEqual([]);
  });
});

describe('scope stamping', () => {
  it('stamps the active scope on file and diff tabs, and opens the same path per scope', () => {
    useActiveBasesStore.setState({ bases: { projectPath: PROJECT }, scopeKey: 'proj-a:/a' });
    emit({ type: 'open-file', path: 'src/a.ts', mode: 'permanent' });
    emit({ type: 'open-diff', path: 'src/d.ts' });
    useActiveBasesStore.setState({ scopeKey: 'proj-b:/b' });
    emit({ type: 'open-file', path: 'src/a.ts' });
    expect(tabs().map((t) => [t.kind, t.path, t.scopeKey])).toEqual([
      ['code', 'src/a.ts', 'proj-a:/a'],
      ['diff', 'src/d.ts', 'proj-a:/a'],
      ['code', 'src/a.ts', 'proj-b:/b'],
    ]);
  });
});

describe('overlay and command intents', () => {
  it('opens the palette, find-in-path and review overlays', () => {
    emit({ type: 'open-search-palette' });
    emit({ type: 'open-find-in-path', scopePath: 'src', scopeType: 'directory' });
    emit({ type: 'open-review' });
    expect(useOverlaysStore.getState()).toMatchObject({
      paletteOpen: true,
      findInPath: { scopePath: 'src', scopeType: 'directory' },
      reviewOpen: true,
    });
  });

  it('open-settings shows the Settings rail view and toggle-sidebar flips the sidebar', () => {
    useUiPrefs.setState({ sidebarView: 'chats' });
    const visible = useUiPrefs.getState().sidebarVisible;
    emit({ type: 'open-settings' });
    emit({ type: 'toggle-sidebar' });
    expect(useUiPrefs.getState()).toMatchObject({ sidebarView: 'settings', sidebarVisible: !visible });
  });

  it('open-settings with a tab opens Settings at that tab', () => {
    useSettingsStore.getState().setActiveTab('general');
    emit({ type: 'open-settings', tab: 'providers' });
    expect(useSettingsStore.getState().activeTab).toBe('providers');
    expect(useUiPrefs.getState().sidebarView).toBe('settings');
  });

  it('toggle-workspace-files opens a closed panel and lights the workspace', () => {
    emit({ type: 'toggle-workspace-files' });
    expect(isFilesPanelOpen()).toBe(true);
    expect(isWorkspaceActive()).toBe(true);
  });

  it('toggle-workspace-files shows an open panel the hidden workspace keeps out of sight', () => {
    useWorkspaceFilesPanel.getState().setOpen(true);
    emit({ type: 'toggle-workspace-files' });
    expect(isFilesPanelOpen()).toBe(true);
    expect(isWorkspaceActive()).toBe(true);
  });

  it('toggle-workspace-files closes a panel on screen without touching the layout', () => {
    useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} } });
    useWorkspaceFilesPanel.getState().setOpen(true);
    const layoutBefore = useLayoutStore.getState().layout;
    emit({ type: 'toggle-workspace-files' });
    expect(isFilesPanelOpen()).toBe(false);
    expect(useLayoutStore.getState().layout).toBe(layoutBefore);
  });
});
