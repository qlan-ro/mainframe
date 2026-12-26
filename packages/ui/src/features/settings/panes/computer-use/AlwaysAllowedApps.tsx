import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import type { AlwaysAllowedApp } from '@qlan-ro/mainframe-types';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { useAlwaysAllowedApps } from '@/features/computer-use/use-computer';
import { computerApi } from '@/lib/api/computer';
import { errorMessage } from '@/lib/error-message';
import { SaveError, saveErrorMessage } from '../shared/SaveError';
import { SettingsSection } from '../shared/SettingsSection';

/** Only the helper's own panel adds an app, so this list has no way to. */
export function AlwaysAllowedApps() {
  const { apps, error, refresh } = useAlwaysAllowedApps();
  return (
    <SettingsSection title="Always allowed apps">
      {error !== undefined ? (
        <StateRow
          state="failed"
          message="Couldn’t load the apps"
          reason={errorMessage(error)}
          onRetry={refresh}
          testId="computer-use-apps-retry"
        />
      ) : !apps ? (
        <StateRow state="loading" message="Loading apps…" onRetry={refresh} testId="computer-use-apps-loading-retry" />
      ) : apps.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground" data-testid="computer-use-apps-empty">
          No apps yet. When an agent asks for one, you can choose “Always allow this app”.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {apps.map((app) => (
            <AppRow key={app.entryId} app={app} onRemoved={refresh} />
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}

/** The signer tells two apps with one name apart; without one, the approval ends with the next build. */
function covers({ mode, signer }: AlwaysAllowedApp): string {
  const may = mode === 'seeAndControl' ? 'See and control' : 'See only';
  return `${may} · ${signer ? `signed by ${signer}` : 'this build only'}`;
}

function AppRow({ app, onRemoved }: { app: AlwaysAllowedApp; onRemoved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await computerApi.removeAlwaysAllowed(app.entryId);
      await onRemoved();
    } catch (e: unknown) {
      setError(saveErrorMessage(e));
    }
    setBusy(false);
  }

  return (
    <li className="group flex items-center justify-between gap-4 py-3" data-testid={`computer-use-app-${app.entryId}`}>
      <div className="min-w-0 flex-1">
        <FadeLabel className="text-sm font-medium text-foreground">{app.name}</FadeLabel>
        <FadeLabel className="mt-0.5 text-xs text-muted-foreground">{covers(app)}</FadeLabel>
        <SaveError message={error} />
      </div>
      <RowActions>
        <Button
          variant="ghost"
          size="xs"
          busy={busy}
          aria-label={`Remove ${app.name}`}
          onClick={() => void remove()}
          data-testid={`computer-use-remove-${app.entryId}`}
        >
          Remove
        </Button>
      </RowActions>
    </li>
  );
}
