import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DaemonMeta, WorkerProvider, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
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
const byProvider = (list: WorkerProviderStatus[]): Statuses => Object.fromEntries(list.map((s) => [s.provider, s]));
export interface SignIn {
  provider: WorkerProvider;
  terminalId: string;
  exited: boolean;
}

function useSignIn(meta: WorkerRef, setError: (text: string) => void, refresh: () => Promise<void>) {
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const live = useRef<string | null>(null);
  const close = useCallback(() => {
    if (live.current) disposeCachedTerminal(live.current);
    live.current = null;
    setSignIn(null);
  }, []);
  useEffect(() => close, [close]);
  const start = useCallback(
    async (provider: WorkerProvider) => {
      close();
      setError('');
      try {
        const onExit = () => setSignIn((s) => (s?.terminalId === live.current ? { ...s, exited: true } : s));
        const terminalId = await openWorkerSignIn(meta, provider, onExit);
        live.current = terminalId;
        setSignIn({ provider, terminalId, exited: false });
      } catch (e) {
        setError(providerError(e, 'Couldn’t open a sign-in terminal on this worker.'));
      }
    },
    [meta, close, setError],
  );
  const finish = useCallback(() => {
    close();
    void refresh();
  }, [close, refresh]);
  return { signIn, start, finish, cancel: close };
}

export function useWorkerProviders({ id, host }: DaemonMeta) {
  const meta = useMemo(() => ({ id, host }), [id, host]);
  const [statuses, setStatuses] = useState<Statuses>({});
  const [checking, setChecking] = useState(true);
  const [installing, setInstalling] = useState<WorkerProvider | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Record<WorkerProvider, boolean>>({ claude: true, codex: true });

  useEffect(() => {
    let current = true;
    workerProviders(meta)
      .then(
        (list) => current && setStatuses(byProvider(list)),
        (e: unknown) => current && setError(providerError(e, CHECK_FAILED)),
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
      setStatuses(byProvider(await workerProviders(meta)));
    } catch (e) {
      setError(providerError(e, CHECK_FAILED));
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
  const toggle = (provider: WorkerProvider) => setSelected((s) => ({ ...s, [provider]: !s[provider] }));
  const signIn = useSignIn(meta, setError, refresh);
  return { statuses, checking, installing, error, selected, toggle, refresh, install, ...signIn };
}
export type WorkerProvidersState = ReturnType<typeof useWorkerProviders>;
