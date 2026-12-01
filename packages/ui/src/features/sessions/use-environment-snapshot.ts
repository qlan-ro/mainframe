import { useLayoutEffect, useState } from 'react';
import { listChatsFrom } from '@/lib/api/chats';
import { getProjectsFrom } from '@/lib/api/projects';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { resolveDaemonReadTarget } from '../daemon/use-daemon-registry';
import { subscribeDaemonReadInvalidation } from '../daemon/daemon-read-invalidation';

export type EnvironmentSnapshot = {
  projects: { id: string; name: string }[];
  sessions: { id: string; projectId: string; title: string }[];
};

type State = { status: 'loading' | 'loaded' | 'unavailable' | 'needs-repair'; data?: EnvironmentSnapshot };

async function readSnapshot(id: string, host: string, signal: AbortSignal): Promise<State> {
  const target = await resolveDaemonReadTarget(id, host);
  if (!target) return { status: 'needs-repair' };
  signal.throwIfAborted();
  const projects = await getProjectsFrom(target, signal);
  signal.throwIfAborted();
  const chats = await listChatsFrom(target, signal);
  return {
    status: 'loaded',
    data: {
      projects: projects.map(({ id, name }) => ({ id, name })),
      sessions: chats
        .filter((chat) => !chat.temporary && chat.status !== 'archived')
        .map(({ id, projectId, title }) => ({ id, projectId, title: title || 'Untitled session' })),
    },
  };
}

export function useEnvironmentSnapshot(id: string, host: string, open: boolean, refresh: number): State {
  const [state, setState] = useState<State & { refresh: number }>({ status: 'loading', refresh: -1 });
  useLayoutEffect(() => {
    const controller = new AbortController();
    const active = getActiveDaemon();
    const unsubscribe = subscribeDaemonReadInvalidation((changed) => {
      if (id !== changed) return;
      controller.abort();
      setState((previous) => ({ ...previous, status: 'unavailable', refresh }));
    });
    const unsubscribeActive = subscribeActiveDaemon((next) => {
      if (next.id === active.id && next.baseUrl === active.baseUrl) return;
      controller.abort();
      setState({ status: 'unavailable', refresh });
    });
    if (open) {
      void readSnapshot(id, host, controller.signal).then(
        (result) => {
          if (controller.signal.aborted) return;
          setState((previous) => ({ ...previous, ...result, refresh }));
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          const status = error instanceof ApiRequestError && error.status === 401 ? 'needs-repair' : 'unavailable';
          setState((previous) => ({ ...previous, status, refresh }));
        },
      );
    }
    return () => {
      controller.abort();
      unsubscribe();
      unsubscribeActive();
    };
  }, [id, host, open, refresh]);
  return state.refresh === refresh ? state : { ...state, status: 'loading' };
}
