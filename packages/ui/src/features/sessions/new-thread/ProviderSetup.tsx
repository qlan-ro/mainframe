import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAdapters } from '@/store/adapters';
import { InstallRow } from '@/features/provider-setup/InstallRow';
import { useLocalSetup } from '@/features/provider-setup/use-local-setup';

function SetupList({ onBegin }: { onBegin: () => void }) {
  const { setup, rows, failed, update, reload } = useLocalSetup(onBegin);
  if (failed)
    return (
      <div>
        <p role="alert" className="text-body text-fail">
          Couldn’t check which providers are installed.
        </p>
        <Button data-testid="provider-check-retry" variant="outline" onClick={reload}>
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
