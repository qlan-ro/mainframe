import { useEffect, useRef, useState, type Dispatch, type SetStateAction, type RefObject } from 'react';
import type {
  CreateExternalMcpClient,
  CreatedExternalMcpClient,
  ExternalMcpClients,
  Project,
} from '@qlan-ro/mainframe-types';
import { createExternalMcpClient, getExternalMcpClients, revokeExternalMcpClient } from '@/lib/api/external-mcp';
import { getProjects } from '@/lib/api/projects';

interface State {
  data: ExternalMcpClients | null;
  projects: Project[];
  created: CreatedExternalMcpClient | null;
  error: string | null;
  addError?: string;
  busy: boolean;
}

export function useExternalClients(port: number) {
  const [state, setState] = useState<State>({ data: null, projects: [], created: null, error: null, busy: true });
  const [revision, setRevision] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getExternalMcpClients(port), getProjects(port)])
      .then(([data, projects]) => {
        if (active) setState((s) => ({ ...s, data, projects, error: null, busy: false }));
      })
      .catch(() => {
        if (active) setState((s) => ({ ...s, error: 'Mainframe didn’t answer', busy: false }));
      });
    return () => {
      active = false;
    };
  }, [port, revision]);
  const actions = useClientActions(port, setState, alive);
  return {
    ...state,
    ...actions,
    dismissKey: () => setState((s) => ({ ...s, created: null })),
    retry: () => {
      setState((s) => ({ ...s, busy: true }));
      setRevision((r) => r + 1);
    },
  };
}

function useClientActions(port: number, setState: Dispatch<SetStateAction<State>>, alive: RefObject<boolean>) {
  async function create(input: CreateExternalMcpClient) {
    setState((s) => ({ ...s, busy: true, addError: undefined }));
    try {
      const created = await createExternalMcpClient(port, input);
      if (alive.current)
        setState((s) => ({
          ...s,
          created,
          data: s.data && { ...s.data, clients: [created.client, ...s.data.clients] },
        }));
    } catch {
      if (alive.current)
        setState((s) => ({ ...s, addError: 'Couldn’t add the client. Check the list before you try again.' }));
    } finally {
      if (alive.current) setState((s) => ({ ...s, busy: false }));
    }
  }
  async function revoke(id: string) {
    await revokeExternalMcpClient(port, id).catch(() => {
      throw new Error('Mainframe didn’t answer, so it may still have access. Try again.');
    });
    if (alive.current)
      setState((s) => ({
        ...s,
        created: s.created?.client.id === id ? null : s.created,
        data: s.data && { ...s.data, clients: s.data.clients.filter((c) => c.id !== id) },
      }));
  }
  return { create, revoke };
}
