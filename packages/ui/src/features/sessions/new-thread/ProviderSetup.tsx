import { useState } from 'react';
import { StateRow } from '@/features/shared/StateRow';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAdapters } from '@/store/adapters';
import { InstallRow } from '@/features/provider-setup/InstallRow';
import { WELCOME_TEXT } from './welcome-parts';
import { useLocalSetup } from '@/features/provider-setup/use-local-setup';

function SetupList({ onBegin }: { onBegin: () => void }) {
  const { setup, rows, failed, update, reload } = useLocalSetup(onBegin);
  if (failed)
    return (
      <StateRow
        state="failed"
        message="Couldn’t check which providers are installed"
        reason="This Mac didn’t answer"
        onRetry={reload}
        testId="provider-check-retry"
      />
    );
  if (!setup || rows.some((row) => row.account === 'signed-in') || !rows.length) return null;
  return (
    <section aria-label="Set up a provider" className={WELCOME_TEXT}>
      <p className="pb-1.5 text-body text-muted-foreground">
        {rows.some((row) => row.installed)
          ? 'Sessions run on Claude Code or Codex, and one is enough. Sign in to start.'
          : 'Sessions run on Claude Code or Codex. Neither is installed on this Mac yet, and one is enough.'}
      </p>
      <div className="divide-y">
        {rows.map((row) => (
          <InstallRow key={row.provider} row={row} api={setup.api} canRun={setup.canRun} update={update} />
        ))}
      </div>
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
