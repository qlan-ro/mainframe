/** What is saved of a session's workspace, by the worker it is on and whether it has ended. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { nameWorkerDatabase } from '@/lib/daemon/worker-database';
import { useLayoutStore } from '../layout';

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
