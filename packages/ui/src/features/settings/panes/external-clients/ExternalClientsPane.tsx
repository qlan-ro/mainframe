import { StateRow } from '@/features/shared/StateRow';
import { SettingsSection } from '../shared/SettingsSection';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { ClientForm } from './ClientForm';
import { ClientKey } from './ClientKey';
import { ClientList } from './ClientList';
import { useExternalClients } from './use-external-clients';

export function ExternalClientsPane({ port }: { port: number }) {
  const local = useDaemonIsLocal();
  return (
    <SettingsSection title="External clients">
      {local ? (
        <LocalClients key={port} port={port} />
      ) : (
        <p className="text-sm text-muted-foreground">Manage external clients in Mainframe on the host Mac.</p>
      )}
    </SettingsSection>
  );
}

function LocalClients({ port }: { port: number }) {
  const state = useExternalClients(port);
  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="settings-pane-external-clients">
      <header className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          Connect local tools such as Codex to selected Mainframe projects. Access works only on this Mac.
        </p>
      </header>
      {state.error && (
        <StateRow
          state="failed"
          message="Couldn’t load the clients"
          reason={state.error}
          onRetry={state.retry}
          testId="external-clients-retry"
        />
      )}
      {!state.data && !state.error && (
        <StateRow
          state="loading"
          message="Loading clients…"
          onRetry={state.retry}
          testId="external-clients-loading-retry"
        />
      )}
      {state.data && (
        <>
          {state.created ? (
            <ClientKey created={state.created} endpoint={state.data.endpoint} onDone={state.dismissKey} />
          ) : (
            <ClientForm projects={state.projects} busy={state.busy} error={state.addError} onCreate={state.create} />
          )}
          <ClientList
            clients={state.data.clients}
            projects={state.projects}
            busy={state.busy}
            onRevoke={state.revoke}
          />
        </>
      )}
    </div>
  );
}
