import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkerProvider, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
import { disposeCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import {
  installWorkerProvider,
  openWorkerSignIn,
  providerError,
  workerProviders,
  type WorkerRef,
} from './worker-providers';

type Statuses = Partial<Record<WorkerProvider, WorkerProviderStatus>>;
const CHECK_FAILED = 'Couldn’t check the providers on this worker.';
const signedIn = (list: WorkerProviderStatus[], provider: WorkerProvider) =>
  list.some((s) => s.provider === provider && s.account === 'signed-in');
const byProvider = (list: WorkerProviderStatus[]): Statuses => Object.fromEntries(list.map((s) => [s.provider, s]));
export interface SignIn {
  provider: WorkerProvider;
  terminalId: string;
  exited: boolean;
}

function useSignIn(meta: WorkerRef, setError: (text: string) => void, check: () => Promise<WorkerProviderStatus[]>) {
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const live = useRef<string | null>(null);
  const ended = useRef<Omit<SignIn, 'exited'> | null>(null);
  const close = useCallback(() => {
    if (live.current) disposeCachedTerminal(live.current);
    live.current = null;
    setSignIn(null);
  }, []);
  useEffect(() => close, [close]);
  /** Asks the worker, and closes a sign-in that ended well. A failed one keeps its text. */
  const recheck = useCallback(async () => {
    const statuses = await check();
    const open = ended.current;
    if (open && open.terminalId === live.current && signedIn(statuses, open.provider)) close();
  }, [close, check]);
  const start = useCallback(
    async (provider: WorkerProvider) => {
      close();
      setError('');
      try {
        let terminalId: string | null = null;
        let exited = false;
        const onExit = () => {
          exited = true;
          if (!terminalId || live.current !== terminalId) return;
          ended.current = { provider, terminalId };
          setSignIn({ provider, terminalId, exited });
          void recheck();
        };
        terminalId = await openWorkerSignIn(meta, provider, onExit);
        live.current = terminalId;
        setSignIn({ provider, terminalId, exited });
        if (exited) onExit();
      } catch (e) {
        setError(providerError(e, 'Couldn’t open a sign-in terminal on this worker.'));
      }
    },
    [meta, close, setError, recheck],
  );
  const cancel = () => {
    const checked = signIn?.exited;
    close();
    if (!checked) void check();
  };
  return { signIn, start, cancel, recheck };
}

export function useWorkerProviders({ id, host }: WorkerRef) {
  const meta = useMemo(() => ({ id, host }), [id, host]);
  const [statuses, setStatuses] = useState<Statuses>({});
  const [checking, setChecking] = useState(true);
  const [installing, setInstalling] = useState<WorkerProvider | null>(null);
  const [error, setError] = useState('');
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    let current = true;
    workerProviders(meta)
      .then(
        (list) => current && setStatuses(byProvider(list)),
        (e: unknown) => {
          if (!current) return;
          setCheckFailed(true);
          setError(providerError(e, CHECK_FAILED));
        },
      )
      .finally(() => current && setChecking(false));
    return () => {
      current = false;
    };
  }, [meta]);
  const refresh = useCallback(async () => {
    setChecking(true);
    setError('');
    try {
      const list = await workerProviders(meta);
      setStatuses(byProvider(list));
      setCheckFailed(false);
      return list;
    } catch (e) {
      setCheckFailed(true);
      setError(providerError(e, CHECK_FAILED));
      return [];
    } finally {
      setChecking(false);
    }
  }, [meta]);

  const install = useCallback(
    async (provider: WorkerProvider) => {
      setInstalling(provider);
      setError('');
      try {
        const status = await installWorkerProvider(meta, provider);
        setStatuses((s) => ({ ...s, [provider]: status }));
      } catch (e) {
        setError(providerError(e, 'Couldn’t install the provider on this worker.'));
      } finally {
        setInstalling(null);
      }
    },
    [meta],
  );
  const signIn = useSignIn(meta, setError, refresh);
  return { statuses, checking, installing, error, checkFailed, install, ...signIn };
}
export type WorkerProvidersState = ReturnType<typeof useWorkerProviders>;
