import { useEffect, useRef, useState } from 'react';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createProviderSetupApi } from '@qlan-ro/mainframe-client-core/api/provider-setup';
import type { LocalProviderStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { getHost } from '@/lib/host';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { refreshAdapters } from '@/store/adapters-seed';
import { useAdapters } from '@/store/adapters';
import { mfToast } from '@/lib/toast';

type Setup = ReturnType<typeof createProviderSetupApi>;
async function localSetup() {
  const host = getHost();
  const port = await host.daemon.port();
  const token = await host.app.getLocalProviderSetupToken();
  const http = createHttpClient({ getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token }, browserFetch);
  return { api: createProviderSetupApi(http), port, canRun: !!token };
}

function setupStatus({ run, installed }: LocalProviderStatus) {
  if (run?.state === 'running')
    return run.step === 'sign-in' ? 'Finish signing in through your browser' : 'Installing…';
  return installed ? 'Needs sign-in' : 'Not installed';
}

function InstallRow({
  row,
  api,
  canRun,
  update,
}: {
  row: LocalProviderStatus;
  api: Setup;
  canRun: boolean;
  update: (row: LocalProviderStatus) => void;
}) {
  const [busy, setBusy] = useState(false);
  const { provider, run, installed, blocked } = row;
  const running = run?.state === 'running';
  const cancel = running && run.step === 'sign-in';
  const action = cancel ? api.cancelSignIn : installed ? api.signIn : api.install;
  const label = cancel ? 'Cancel sign-in' : running ? 'Installing…' : installed ? 'Sign in' : 'Install';
  const start = async () => {
    setBusy(true);
    try {
      update(await action(provider));
    } catch {
      mfToast.error('Couldn’t complete setup. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-3 px-2 py-1">
      <ProviderStatus row={row} />
      {blocked || !canRun ? (
        <Button
          data-testid={`provider-docs-${provider}`}
          variant="outline"
          onClick={() => void getHost().shell.openExternal(row.docsUrl)}
        >
          Setup instructions
        </Button>
      ) : (
        <Button
          data-testid={`provider-setup-${provider}`}
          disabled={busy || (running && !cancel)}
          onClick={() => void start()}
        >
          {label}
        </Button>
      )}
    </div>
  );
}

function useProviderCheck(onBegin: () => void) {
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof localSetup>>>();
  const [rows, setRows] = useState<LocalProviderStatus[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const revision = useRef(0);
  const running = rows.some((row) => row.run?.state === 'running');
  useEffect(() => {
    let active = true;
    const generation = revision.current;
    const read = async () => {
      try {
        const client = await localSetup();
        const next = await client.api.list();
        if (!active || generation !== revision.current) return;
        setSetup(client);
        setRows(next);
        setFailed(false);
        if (next.some((row) => row.installed)) refreshAdapters(client.port);
      } catch {
        if (active) setFailed(true);
      }
    };
    void read();
    const timer = running ? setInterval(() => void read(), 2000) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [attempt, running]);
  const update = (row: LocalProviderStatus) => {
    onBegin();
    revision.current++;
    setRows((prev) => prev.map((item) => (item.provider === row.provider ? row : item)));
    retry((n) => n + 1);
  };
  return { failed, retry, setup, rows, update };
}

function SetupList({ onBegin }: { onBegin: () => void }) {
  const { failed, retry, setup, rows, update } = useProviderCheck(onBegin);
  if (failed)
    return (
      <div>
        <p role="alert" className="text-body text-fail">
          Couldn’t check which providers are installed.
        </p>
        <Button data-testid="provider-check-retry" variant="outline" onClick={() => retry((n) => n + 1)}>
          Check providers again
        </Button>
      </div>
    );
  if (!setup || rows.some((row) => row.account === 'signed-in') || !rows.length) return null;
  return (
    <section aria-label="Set up a provider">
      <p className="px-2 text-body">Install Claude Code or Codex and sign in to start a session.</p>
      {rows.map((row) => (
        <InstallRow key={row.provider} row={row} api={setup.api} canRun={setup.canRun} update={update} />
      ))}
    </section>
  );
}

export function ProviderSetup() {
  const adapters = useAdapters();
  const [started, setStarted] = useState(false);
  const missing = adapters.length > 0 && !adapters.some((a) => a.installed && (a.id === 'claude' || a.id === 'codex'));
  return (started || missing) && getActiveDaemon().kind !== 'remote' ? (
    <SetupList onBegin={() => setStarted(true)} />
  ) : null;
}

function ProviderStatus({ row }: { row: LocalProviderStatus }) {
  const { provider, run, blocked } = row;
  const signInUrl = run?.state === 'running' && run.step === 'sign-in' ? run.signInUrl : undefined;
  return (
    <div className="min-w-0 flex-1">
      <p className="text-body font-medium">{provider === 'claude' ? 'Claude Code' : 'Codex'}</p>
      <p role="status" className="text-meta text-muted-foreground wrap-anywhere">
        {run?.error ?? blocked ?? setupStatus(row)}
      </p>
      {signInUrl && (
        <Button
          data-testid={`provider-open-sign-in-${provider}`}
          variant="outline"
          size="xs"
          onClick={() => void getHost().shell.openExternal(signInUrl)}
        >
          Open sign-in page
        </Button>
      )}
    </div>
  );
}
