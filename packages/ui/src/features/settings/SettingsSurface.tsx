import { useEffect, useState } from 'react';
import { getProviderSettings, getGeneralSettings } from '@/lib/api/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { StateRow } from '@/features/shared/StateRow';
import { refreshAdapters } from '@/store/adapters-seed';
import { useSettingsStore } from '@/store/settings';
import { SettingsContent } from './SettingsContent';
import { SettingsResults } from './SettingsResults';
import { needsWorkerValues } from './settings-tabs';

function useWorkerSettings(port: number) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const sameWorker = sameWorkerCheck();
    const current = () => !cancelled && sameWorker();
    const { setLoading, loadProviders, loadGeneral } = useSettingsStore.getState();
    setLoading(true);
    void refreshAdapters(port);
    Promise.all([getProviderSettings(port), getGeneralSettings(port)]).then(
      ([providers, general]) => {
        if (!current()) return;
        loadProviders(providers);
        loadGeneral(general);
        setLoading(false);
        setStatus('ready');
      },
      () => {
        if (!current()) return;
        setLoading(false);
        setStatus('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [port, attempt]);
  function retry() {
    setStatus('loading');
    setAttempt((n) => n + 1);
  }
  return { status, retry };
}

function WorkerValues({ status, retry }: { status: 'loading' | 'failed'; retry: () => void }) {
  const retryProps = { onRetry: retry, testId: 'settings-load-retry' };
  if (status === 'loading')
    return <StateRow state="loading" message="Loading the worker’s settings…" {...retryProps} />;
  return (
    <StateRow
      state="failed"
      message="Could not load the worker’s settings."
      reason="Check the connection to it."
      {...retryProps}
    />
  );
}

export function SettingsSurface({ port }: { port: number }) {
  const workerId = useActiveWorkerId();
  return <WorkerSettings key={workerId + ':' + port} port={port} />;
}

function WorkerSettings({ port }: { port: number }) {
  const activeTab = useSettingsStore((s) => s.activeTab);
  const query = useSettingsStore((s) => s.search.trim());
  const { status, retry } = useWorkerSettings(port);
  const waiting = status !== 'ready' && <WorkerValues status={status} retry={retry} />;
  return (
    <div data-testid="settings-surface" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div key={query ? 'search' : activeTab} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pt-5 pb-8">
          {query ? (
            <SettingsResults query={query} port={port} waiting={waiting} />
          ) : waiting && needsWorkerValues(activeTab) ? (
            waiting
          ) : (
            <SettingsContent port={port} activeTab={activeTab} />
          )}
        </div>
      </div>
    </div>
  );
}
