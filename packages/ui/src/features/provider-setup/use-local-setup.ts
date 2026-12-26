import { useEffect, useRef, useState } from 'react';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createProviderSetupApi } from '@qlan-ro/mainframe-client-core/api/provider-setup';
import type { LocalProviderStatus } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { refreshAdapters } from '@/store/adapters-seed';

export type Setup = ReturnType<typeof createProviderSetupApi>;
async function localSetup() {
  const host = getHost();
  const port = await host.daemon.port();
  const token = await host.app.getLocalProviderSetupToken();
  const http = createHttpClient({ getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token }, browserFetch);
  return { api: createProviderSetupApi(http), port, canRun: !!token };
}

export function useLocalSetup(onBegin?: () => void) {
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof localSetup>>>();
  const [rows, setRows] = useState<LocalProviderStatus[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const revision = useRef(0);
  useEffect(() => {
    if (getActiveDaemon().kind !== 'local') return;
    let active = true;
    const generation = revision.current;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const client = await localSetup();
        const next = await client.api.list();
        if (!active || generation !== revision.current) return;
        setSetup(client);
        setRows(next);
        setFailed(false);
        if (next.some((row) => row.run?.state === 'running')) timer = setTimeout(() => void read(), 2000);
        else if (next.some((row) => row.installed)) refreshAdapters(client.port);
      } catch {
        if (active && generation === revision.current) setFailed(true);
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt]);
  const update = (row: LocalProviderStatus) => {
    onBegin?.();
    revision.current++;
    setRows((prev) => prev.map((item) => (item.provider === row.provider ? row : item)));
    retry((n) => n + 1);
  };

  return { setup, rows, failed, update, reload: () => retry((n) => n + 1) };
}
