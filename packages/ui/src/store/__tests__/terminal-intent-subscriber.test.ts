import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { setHostForTesting, resetHostForTesting } from '@/lib/host';

const createSessionSpy = vi.fn();
vi.mock('@/features/terminal/create-terminal', () => ({
  createTerminalSession: (...a: unknown[]) => createSessionSpy(...a),
}));

// The orphan-cleanup path disposes the cache entry (which kills the PTY).
const disposeSpy = vi.fn();
vi.mock('@/features/terminal/terminal-cache-lifecycle', () => ({
  disposeCachedTerminal: (...a: unknown[]) => disposeSpy(...a),
}));

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

const requestFocusSpy = vi.fn();
vi.mock('@/features/terminal/terminal-focus', () => ({
  requestTerminalFocus: (...a: unknown[]) => requestFocusSpy(...a),
}));

import { emitSurfaceIntent } from '../surface-intents';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '../active-bases-store';
import { useLayoutStore } from '../layout';
import { subscribeToTerminalIntents } from '../terminal-intent-subscriber';

describe('subscribeToTerminalIntents', () => {
  let unsub: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    createSessionSpy.mockResolvedValue({ id: 'term-1', title: 'Terminal' });
    setHostForTesting(new FakeHostBridge({ app: { getHomedir: '/Users/me' } }));
    useActiveBasesStore.setState({ bases: {}, scopeKey: null });
    useLayoutStore.setState({
      layout: { top: ['chat'], topFlex: {} },
      run: null,
      sessions: new Map(),
      activeSessionId: null,
    });
    unsub = subscribeToTerminalIntents();
  });

  afterEach(() => {
    unsub();
    resetHostForTesting();
  });

  it('opens a focused terminal in the homedir when no project is active', async () => {
    const addSpy = vi.spyOn(useLayoutStore.getState(), 'addRunTab').mockReturnValue(true);
    emitSurfaceIntent({ type: 'open-file-picker' });
    emitSurfaceIntent({ type: 'new-terminal' });
    await vi.waitFor(() => expect(createSessionSpy).toHaveBeenCalledTimes(1));
    expect(createSessionSpy).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/Users/me' }));
    await vi.waitFor(() => expect(addSpy).toHaveBeenCalled());
    expect(addSpy).toHaveBeenCalledWith(
      { id: 'term-1', kind: 'terminal', title: 'Terminal', daemonId: 'local', folder: '~' },
      undefined,
    );
    await vi.waitFor(() => expect(requestFocusSpy).toHaveBeenCalledWith('term-1'));
    expect(disposeSpy).not.toHaveBeenCalled();
  });

  it('uses worktreePath as cwd when active, stamps scopeKey, and passes paneId through', async () => {
    useActiveBasesStore.setState({ bases: { worktreePath: '/wt', projectPath: '/proj' }, scopeKey: 'proj-1:/wt' });
    const addSpy = vi.spyOn(useLayoutStore.getState(), 'addRunTab').mockReturnValue(true);
    emitSurfaceIntent({ type: 'new-terminal', paneId: 'pane-x' });
    await vi.waitFor(() => expect(createSessionSpy).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/wt' })));
    await vi.waitFor(() =>
      expect(addSpy).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'terminal', scopeKey: 'proj-1:/wt' }),
        'pane-x',
      ),
    );
  });

  it('types a command in the folder it is meant for, and says when no terminal could be opened', async () => {
    useActiveBasesStore.setState({ bases: { projectPath: '/proj' }, scopeKey: 'proj-1:/proj' });
    vi.spyOn(useLayoutStore.getState(), 'addRunTab').mockReturnValue(true);
    createSessionSpy.mockRejectedValueOnce(new Error('No shell found'));
    emitSurfaceIntent({ type: 'new-terminal', folder: '/other', command: 'pnpm test' });
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Couldn’t open a terminal', { description: 'No shell found' }),
    );
    expect(createSessionSpy).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/other', typed: 'pnpm test' }));
  });

  describe('when what is on screen changes while the terminal is created', () => {
    const here = getActiveDaemon();
    const layout = () => useLayoutStore.getState();
    const terminals = () => [...layout().sessions].filter(([, ws]) => ws.run).map(([id]) => id);
    async function openWhile(change: () => void) {
      layout().setActiveSession('__LOCALID_1');
      createSessionSpy.mockImplementation(async () => (change(), { id: 'term-1', title: 'Terminal' }));
      emitSurfaceIntent({ type: 'new-terminal' });
      await vi.waitFor(() =>
        expect(disposeSpy.mock.calls.length + requestFocusSpy.mock.calls.length).toBeGreaterThan(0),
      );
    }
    // The other tests leave their spy in the store.
    beforeEach(() => useLayoutStore.setState({ addRunTab: useLayoutStore.getInitialState().addRunTab }));
    afterEach(() => {
      setActiveDaemon(here);
      chatControllerRegistry.disposeAll();
    });

    it.each([
      ['another session is opened', () => layout().setActiveSession('other')],
      ['another worker is opened', () => setActiveDaemon({ ...here, id: 'studio' })],
    ])('ends it, still empty, when %s', async (_what, change) => {
      await openWhile(change);
      expect(disposeSpy).toHaveBeenCalledExactlyOnceWith('term-1');
      expect(terminals()).toEqual([]);
    });

    it('keeps it when the unsent session only got its real id', async () => {
      await openWhile(() => {
        const controller = chatControllerRegistry.getOrCreate('__LOCALID_1', 1);
        chatControllerRegistry.adopt(controller, 'chat-1');
        layout().adoptSession('__LOCALID_1', 'chat-1');
      });
      expect(disposeSpy).not.toHaveBeenCalled();
      expect(terminals()).toEqual(['chat-1']);
    });
  });

  // M6: the pane closed while the terminal was being created, so the new PTY must not be stranded.
  it('disposes the orphaned terminal when the target pane vanished during create', async () => {
    vi.spyOn(useLayoutStore.getState(), 'addRunTab').mockReturnValue(false);
    emitSurfaceIntent({ type: 'new-terminal', paneId: 'pane-gone' });
    await vi.waitFor(() => expect(createSessionSpy).toHaveBeenCalled());
    await vi.waitFor(() => expect(disposeSpy).toHaveBeenCalledWith('term-1'));
    expect(requestFocusSpy).not.toHaveBeenCalled();
  });
});
