import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { nameWorkerDatabase } from '@/lib/daemon/worker-database';
import { layoutPersistOptions, reviveSessions, sanitizeRun, serializeSessions } from '../layout-persist';
import { useLayoutStore } from '../layout';
import type { RunState } from '../run-pane';
import type { SessionWorkspace } from '../layout';

const layout: SessionWorkspace['layout'] = {
  top: ['chat', 'workspace'],
  topFlex: { chat: 0.6, workspace: 0.4 },
};

const run = (tabs: Array<{ id: string; kind: string; title: string; path?: string; config?: string }>): RunState =>
  ({ dir: 'v', flex: [1, 1], panes: [{ id: 'p1', active: tabs[0]?.id ?? null, tabs }] }) as RunState;

describe('layout-persist', () => {
  it('drops process tabs, keeps file and url tabs intact, and nulls a run left empty', () => {
    const url = { id: 'u1', kind: 'url', title: 'localhost:5173', url: 'http://localhost:5173/' };
    const code = { id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' };
    const out = sanitizeRun(
      run([
        { id: 't1', kind: 'terminal', title: 'bash' },
        code,
        { id: 'pv', kind: 'preview', title: 'web', config: 'dev' },
        { id: 'cs', kind: 'console', title: 'proc', config: 'dev' },
        url,
      ]),
    )!;
    expect(out.panes[0]!.tabs).toEqual([code, url]);
    expect(out.panes[0]!.active).toBe('c1');
    expect(
      sanitizeRun(
        run([
          { id: 't1', kind: 'terminal', title: 'bash' },
          { id: 'pv', kind: 'preview', title: 'web', config: 'dev' },
        ]),
      ),
    ).toBeNull();
  });

  it('restores only stable HTML tab metadata on the originating daemon', () => {
    const report = {
      id: 'report',
      title: 'report.htm',
      path: 'docs/report.htm',
      kind: 'html',
      mode: 'permanent',
      scopeKey: 'p:/repo',
      daemonId: 'local',
    };
    const loaded = {
      ...report,
      htmlIdentity: 'sensitive',
      openRequest: 3,
      srcDoc: '<p>Private</p>',
      ticket: 'temporary',
    };
    const other = { ...loaded, id: 'other', daemonId: 'remote' };
    const sessions = serializeSessions(new Map([['chat', { layout, run: run([loaded, other]) }]]));
    expect(sessions['chat']?.run?.panes[0]?.tabs).toEqual([report]);
    expect(reviveSessions(sessions).get('chat')?.run?.panes[0]?.tabs).toEqual([report]);
  });

  it('serializeSessions sanitizes run and skips __LOCALID_ drafts', () => {
    const sessions = new Map<string, SessionWorkspace>([
      ['chat-1', { layout, run: run([{ id: 't1', kind: 'terminal', title: 'bash' }]) }],
      ['__LOCALID_9', { layout, run: null }],
    ]);
    const out = serializeSessions(sessions);
    expect(Object.keys(out)).toEqual(['chat-1']);
    // terminal-only run sanitized away
    expect(out['chat-1']!.run).toBeNull();
    // layout kept fully
    expect(out['chat-1']!.layout.topFlex).toEqual({ chat: 0.6, workspace: 0.4 });
  });
});

describe('the bottom strip the chat split parked the workspace in', () => {
  const migrated = (layout: unknown, tabs: Parameters<typeof run>[0] = []) =>
    (
      layoutPersistOptions.merge!(
        { sessions: { 'chat-1': { layout, run: tabs.length > 0 ? run(tabs) : null } } },
        useLayoutStore.getState(),
      ) as { sessions: Map<string, SessionWorkspace> }
    ).sessions.get('chat-1')!;

  it('brings a parked workspace back beside the chat, still lit, with its tabs', () => {
    const out = migrated({ top: ['chat'], bottom: 'workspace', topFlex: {}, vFlex: { top: 1, bottom: 0.4 } }, [
      { id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' },
    ]);
    expect(out.layout).toEqual({ top: ['chat', 'workspace'], topFlex: {} });
    expect(out.run!.panes[0]!.tabs.map((t) => t.id)).toEqual(['c1']);
  });

  it('keeps the dragged widths', () => {
    const out = migrated({
      top: ['chat', 'workspace'],
      bottom: null,
      topFlex: { chat: 0.35, workspace: 0.65 },
      vFlex: { top: 1, bottom: 0.4 },
    });
    expect(out.layout).toEqual({ top: ['chat', 'workspace'], topFlex: { chat: 0.35, workspace: 0.65 } });
  });
});

const LAYOUT_SCOPED_KEY = 'mf:session-layout::local';

describe('layout store persistence', () => {
  beforeEach(() => {
    setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null });
    localStorage.clear();
    useLayoutStore.setState({ sessions: new Map(), activeSessionId: null });
  });

  const savedIds = () => Object.keys(JSON.parse(localStorage.getItem(LAYOUT_SCOPED_KEY)!).state.sessions);

  it('stops saving an ended session but keeps its workspace for this run, and saves it again once it is back', () => {
    const { addRunTab, endSessions, setActiveSession } = useLayoutStore.getState();
    setActiveSession('chat-a');
    addRunTab({ id: 't1', kind: 'terminal', title: 'zsh' });
    setActiveSession('chat-b');
    endSessions(['chat-a', 'unknown']);
    expect(savedIds()).toEqual(['chat-b']);

    setActiveSession('chat-a');
    expect(useLayoutStore.getState().run?.panes[0]?.tabs.map((tab) => tab.id)).toEqual(['t1']);
    expect(savedIds()).toEqual(['chat-a', 'chat-b']);
  });

  it('remembers across a restart, and through changes, which worker a session is on', async () => {
    nameWorkerDatabase('mac');
    useLayoutStore.getState().setActiveSession('chat-a');
    useLayoutStore.getState().toggleSurface('workspace');
    await useLayoutStore.persist.rehydrate();
    nameWorkerDatabase('studio');
    useLayoutStore.getState().endSessions(['chat-a']);
    nameWorkerDatabase(null);
    expect(useLayoutStore.getState().sessions.get('chat-a')?.worker).toBe('mac');
    expect(savedIds()).toEqual(['chat-a']);
  });
});

describe('conversation tabs', () => {
  const TABS_KEY = 'mf:conversation-tabs::local';
  const fork = { id: 'chat-f', kind: 'chat' as const, title: 'Fork', chatId: 'f', role: 'fork' as const };
  const agent = { id: 'agent-c', kind: 'agent' as const, title: 'reviewer', chatId: 'chat-1', toolCallId: 'c' };
  const file = { id: 'c1', kind: 'code' as const, title: 'a.ts', path: 'a.ts' };
  const stored = (key = LAYOUT_SCOPED_KEY) => JSON.parse(localStorage.getItem(key)!);
  /** As a restart: the store starts empty and reads what was written. */
  async function restart() {
    const layoutRaw = localStorage.getItem(LAYOUT_SCOPED_KEY);
    const tabsRaw = localStorage.getItem(TABS_KEY);
    useLayoutStore.setState({ sessions: new Map(), activeSessionId: null, run: null });
    if (layoutRaw != null) localStorage.setItem(LAYOUT_SCOPED_KEY, layoutRaw);
    if (tabsRaw != null) localStorage.setItem(TABS_KEY, tabsRaw);
    await useLayoutStore.persist.rehydrate();
    useLayoutStore.getState().setActiveSession('chat-1');
  }
  const panes = () =>
    useLayoutStore.getState().run?.panes.map((p) => ({ tabs: p.tabs.map((t) => t.id), active: p.active })) ?? null;

  beforeEach(() => {
    setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null });
    localStorage.clear();
    useLayoutStore.setState({
      sessions: new Map(),
      activeSessionId: null,
      run: null,
      layout: { top: ['chat'], topFlex: {} },
    });
    useLayoutStore.getState().setActiveSession('chat-1');
  });

  it('come back across a restart, in their place and in front', async () => {
    const { addRunTab } = useLayoutStore.getState();
    addRunTab(fork);
    addRunTab(file);
    addRunTab(agent);
    await restart();
    expect(panes()).toEqual([{ tabs: ['chat-f', 'c1', 'agent-c'], active: 'agent-c' }]);
    expect(useLayoutStore.getState().run!.panes[0]!.tabs[0]).toEqual({ ...fork, suppressComposerAutofocus: true });
    expect(useLayoutStore.getState().run!.panes[0]!.tabs[2]).toEqual({ ...agent, suppressComposerAutofocus: true });
  });

  it('come back behind the file that was in front', async () => {
    useLayoutStore.getState().addRunTab(fork);
    useLayoutStore.getState().addRunTab(file);
    await restart();
    expect(panes()).toEqual([{ tabs: ['chat-f', 'c1'], active: 'c1' }]);
  });

  it('come back with nothing else open, and in a pane of their own', async () => {
    useLayoutStore.getState().addRunTab(fork);
    await restart();
    expect(panes()).toEqual([{ tabs: ['chat-f'], active: 'chat-f' }]);

    useLayoutStore.setState({
      sessions: new Map([
        [
          'chat-1',
          {
            layout,
            run: {
              dir: 'h' as const,
              flex: [2, 1],
              panes: [
                { id: 'p1', tabs: [fork], active: 'chat-f' },
                { id: 'p2', tabs: [file], active: 'c1' },
              ],
            },
          },
        ],
      ]),
    });
    await restart();
    expect(panes()).toEqual([
      { tabs: ['chat-f'], active: 'chat-f' },
      { tabs: ['c1'], active: 'c1' },
    ]);
    expect(useLayoutStore.getState().run).toMatchObject({ dir: 'h', flex: [2, 1] });
  });

  it('are not in the layout an older build reads, which is one it knows', () => {
    const { addRunTab, setTopFrac } = useLayoutStore.getState();
    addRunTab(file);
    addRunTab(fork);
    setTopFrac(0.4);
    const { version, state } = stored();
    expect(version).toBe(2);
    expect(state.sessions['chat-1']).toEqual({
      layout: {
        top: ['chat', 'workspace'],
        bottom: null,
        topFlex: { chat: 0.4, workspace: 0.6 },
        vFlex: { top: 1, bottom: 0.4 },
      },
      run: { dir: 'v', flex: [1], panes: [{ id: expect.any(String), tabs: [file], active: 'c1' }] },
    });
    expect(localStorage.getItem(LAYOUT_SCOPED_KEY)).not.toContain('"chat-f"');
  });

  it('lost or unreadable, they cost nothing else', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    useLayoutStore.getState().addRunTab(file);
    useLayoutStore.getState().addRunTab(fork);
    localStorage.setItem(TABS_KEY, '{not json');
    await restart();
    expect(panes()).toEqual([{ tabs: ['c1'], active: 'c1' }]);

    localStorage.setItem(TABS_KEY, JSON.stringify({ 'chat-1': { panes: [null, { id: 4, tabs: 'x' }] } }));
    await restart();
    expect(panes()).toEqual([{ tabs: ['c1'], active: 'c1' }]);
    warn.mockRestore();
  });

  it.each([
    ['missing', null],
    ['not JSON', '{not json'],
    ['not an object', '"nope"'],
    ['without a state', '{"version":2}'],
    ['a list', '[]'],
    ['missing this session', JSON.stringify({ state: { sessions: {} }, version: 2 })],
    ['garbage for this session', JSON.stringify({ state: { sessions: { 'chat-1': 'x' } }, version: 2 })],
  ])('outlive a layout that is %s, and the next write', async (_, layoutRaw) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    useLayoutStore.getState().addRunTab(fork);
    const tabs = localStorage.getItem(TABS_KEY)!;
    useLayoutStore.setState({ sessions: new Map(), activeSessionId: null, run: null });
    if (layoutRaw == null) localStorage.removeItem(LAYOUT_SCOPED_KEY);
    else localStorage.setItem(LAYOUT_SCOPED_KEY, layoutRaw);
    localStorage.setItem(TABS_KEY, tabs);
    await useLayoutStore.persist.rehydrate();

    useLayoutStore.getState().setActiveSession('chat-2');
    useLayoutStore.getState().addRunTab(file);
    expect(stored(TABS_KEY)['chat-1'].panes[0].tabs).toEqual([fork]);

    useLayoutStore.getState().setActiveSession('chat-1');
    expect(panes()).toEqual([{ tabs: ['chat-f'], active: 'chat-f' }]);
    expect(useLayoutStore.getState().layout.top).toEqual(['chat']);
    warn.mockRestore();
  });

  describe('when one key is over quota', () => {
    /** Refuses writes to one key, as a full store does. */
    function full(key: string) {
      const write = localStorage.setItem.bind(localStorage);
      vi.spyOn(localStorage, 'setItem').mockImplementation((name, value) => {
        if (name === key) throw new Error('QuotaExceededError');
        write(name, value);
      });
    }
    beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
    afterEach(() => void vi.restoreAllMocks());

    it('the chat tabs are still written, and the app goes on', () => {
      full(LAYOUT_SCOPED_KEY);
      expect(() => useLayoutStore.getState().addRunTab(fork)).not.toThrow();
      expect(stored(TABS_KEY)['chat-1'].panes[0].tabs).toEqual([fork]);
    });

    it('the layout is still written, and the app goes on', () => {
      full(TABS_KEY);
      expect(() => useLayoutStore.getState().addRunTab(file)).not.toThrow();
      expect(stored().state.sessions['chat-1'].run.panes[0].tabs).toEqual([file]);
    });
  });
});
