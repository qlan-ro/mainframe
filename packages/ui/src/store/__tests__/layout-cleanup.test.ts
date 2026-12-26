import { describe, it, expect, vi, beforeEach } from 'vitest';

const killSpy = vi.fn();
const releaseUrlSpy = vi.fn();
vi.mock('../terminal-cleanup', () => ({ killAndDisposeCachedTerminals: (ids: string[]) => killSpy(ids) }));
vi.mock('../url-tunnel-cleanup', () => ({ releaseUrlTunnels: (ids: string[]) => releaseUrlSpy(ids) }));

import { useActiveBasesStore } from '../active-bases-store';
import { useLayoutStore, type WorkspaceLayout } from '../layout';

const FRESH: WorkspaceLayout = { top: ['chat'], topFlex: {} };
const store = () => useLayoutStore.getState();
const lit = () => store().layout.top.includes('workspace');

beforeEach(() => {
  killSpy.mockClear();
  releaseUrlSpy.mockClear();
  useLayoutStore.setState({ layout: { ...FRESH }, run: null, sessions: new Map(), activeSessionId: null });
});

describe('closing kills, hiding does not', () => {
  beforeEach(() => {
    useLayoutStore.setState({
      layout: { top: ['chat', 'workspace'], topFlex: {} },
      run: {
        dir: 'v',
        flex: [1, 1],
        panes: [
          { id: 'p1', tabs: [{ id: 't1', kind: 'terminal', title: 'Terminal' }], active: 't1' },
          { id: 'p2', tabs: [{ id: 't2', kind: 'terminal', title: 'Terminal' }], active: 't2' },
        ],
      },
    });
  });

  it('closeRunTab kills the closed terminal, drops its emptied pane, and collapses with the last one', () => {
    store().closeRunTab('p2', 't2');
    expect(killSpy).toHaveBeenLastCalledWith(['t2']);
    expect(store().run).toMatchObject({ flex: [1, 1], panes: [{ id: 'p1' }] });
    expect(lit()).toBe(true);
    store().closeRunTab('p1', 't1');
    expect(killSpy).toHaveBeenLastCalledWith(['t1']);
    expect(store().run).toBeNull();
    expect(lit()).toBe(false);
  });

  it('hiding the workspace or switching sessions kills nothing and keeps the panes', () => {
    store().toggleSurface('workspace');
    expect(store().run?.panes).toHaveLength(2);
    useLayoutStore.setState({ activeSessionId: 'A' });
    store().setActiveSession('B');
    expect(killSpy).not.toHaveBeenCalled();
  });
});

describe('releaseRunScope', () => {
  beforeEach(() => {
    useActiveBasesStore.setState({ bases: {}, scopeKey: 'p:/a' });
    useLayoutStore.setState({
      layout: { top: ['chat', 'workspace'], topFlex: {} },
      run: {
        dir: 'v',
        flex: [0.4, 0.6],
        panes: [
          {
            id: 'pane-1',
            active: 't2',
            tabs: [
              { id: 't1', kind: 'preview', title: 'A', config: 'dev', scopeKey: 'p:/a' },
              { id: 't2', kind: 'terminal', title: 'sh', scopeKey: 'p:/a' },
              { id: 't3', kind: 'preview', title: 'B', config: 'dev', scopeKey: 'p:/b' },
            ],
          },
          { id: 'pane-2', active: 't4', tabs: [{ id: 't4', kind: 'terminal', title: 'sh2', scopeKey: 'p:/a' }] },
        ],
      },
    });
  });

  it('kills the scope terminals, drops its tabs and emptied panes, and collapses with the last visible tab', () => {
    store().releaseRunScope('p:/a');
    expect(killSpy).toHaveBeenCalledWith(['t2', 't4']);
    expect(store().run).toMatchObject({ flex: [1, 1], panes: [{ id: 'pane-1', active: 't3', tabs: [{ id: 't3' }] }] });
    expect(store().run!.panes).toHaveLength(1);
    expect(lit()).toBe(false);
  });

  it('leaves an unsent session the terminals and tabs of its folder only', () => {
    useLayoutStore.setState({ activeSessionId: '__LOCALID_1' });
    const { run } = store();
    store().releaseRunScope('p:/a');
    expect(killSpy).not.toHaveBeenCalled();
    expect(store().run).toBe(run);
    expect(lit()).toBe(true);

    useActiveBasesStore.setState({ scopeKey: 'p:/b' });
    store().releaseRunScope('p:/a');
    expect(killSpy).toHaveBeenCalledWith(['t2', 't4']);
    expect(store().run!.panes.flatMap((pane) => pane.tabs.map((tab) => tab.id))).toEqual(['t3']);
  });

  it('keeps the workspace for a chat tab left after the release, which every scope shows', () => {
    store().addRunTab({ id: 'chat-f', kind: 'chat', title: 'Fork', chatId: 'f', role: 'fork' });
    store().releaseRunScope('p:/a');
    expect(lit()).toBe(true);
  });

  it('keeps the workspace while its scope shows tabs or nothing showed anyway, and clears it once empty', () => {
    store().releaseRunScope('p:/b');
    expect(lit()).toBe(true);
    useActiveBasesStore.setState({ scopeKey: 'p:/c' });
    store().releaseRunScope('p:/none');
    expect(lit()).toBe(true);
    store().releaseRunScope('p:/a');
    expect(store().run).toBeNull();
    expect(lit()).toBe(false);
  });
});

describe('drafts', () => {
  function draftWithWorkspace() {
    store().setActiveSession('__LOCALID_1');
    store().addRunTab({ id: 't1', kind: 'terminal', title: 'sh' });
    store().addRunTab({ id: 'u1', kind: 'url', title: 'x', url: 'http://x/' });
  }

  it('dropping the active draft disposes its processes and re-seeds a chat-only arrangement', () => {
    draftWithWorkspace();
    store().dropSession('__LOCALID_1');
    expect(killSpy).toHaveBeenCalledWith(['t1']);
    expect(releaseUrlSpy).toHaveBeenCalledWith(['u1']);
    expect(store().sessions.has('__LOCALID_1')).toBe(false);
    expect(store().layout).toEqual(FRESH);
    expect(store().run).toBeNull();
  });

  it('dropping a background draft leaves the session on screen alone', () => {
    draftWithWorkspace();
    store().setActiveSession('chat-a');
    store().dropSession('__LOCALID_1');
    expect(store().sessions.has('__LOCALID_1')).toBe(false);
    expect(store().activeSessionId).toBe('chat-a');
    expect(lit()).toBe(false);
    expect(() => store().dropSession('__LOCALID_1')).not.toThrow();
    expect(store().activeSessionId).toBe('chat-a');
  });

  it('adopting the active draft moves its workspace without disposing and repoints the active session', () => {
    draftWithWorkspace();
    store().adoptSession('__LOCALID_1', 'chat-new');
    expect(killSpy).not.toHaveBeenCalled();
    expect(releaseUrlSpy).not.toHaveBeenCalled();
    expect(store().sessions.has('__LOCALID_1')).toBe(false);
    const adopted = store().sessions.get('chat-new');
    expect(adopted?.layout.top).toContain('workspace');
    expect(adopted?.run?.panes[0]?.tabs.map((t) => t.id)).toEqual(['t1', 'u1']);
    expect(store().activeSessionId).toBe('chat-new');
    store().adoptSession('__LOCALID_1', 'chat-new');
    expect(store().sessions.get('chat-new')).toBe(adopted);
  });

  it('adopting a background draft keeps the active session', () => {
    draftWithWorkspace();
    store().setActiveSession('chat-a');
    store().adoptSession('__LOCALID_1', 'chat-new');
    expect(store().activeSessionId).toBe('chat-a');
    expect(store().sessions.get('chat-new')?.layout.top).toContain('workspace');
  });
});
