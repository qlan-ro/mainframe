import { useState } from 'react';
import type { ComputerApp } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { computerApi } from '@/lib/api/computer';
import { SaveError, saveErrorMessage } from '../shared/SaveError';
import { SettingsSection } from '../shared/SettingsSection';

/** Only the helper's own panel adds an app, so this list has no way to. */
export function AlwaysAllowedApps({ apps, onRemoved }: { apps: ComputerApp[]; onRemoved: () => Promise<void> }) {
  return (
    <SettingsSection title="Always allowed apps">
      {apps.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground" data-testid="computer-use-apps-empty">
          No apps yet. When an agent asks for one, you can choose “Always allow this app”.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {apps.map((app) => (
            <AppRow key={app.bundleId} app={app} onRemoved={onRemoved} />
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}

function AppRow({ app, onRemoved }: { app: ComputerApp; onRemoved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await computerApi.removeAlwaysAllowed(app.bundleId);
      await onRemoved();
    } catch (e: unknown) {
      setError(saveErrorMessage(e));
    }
    setBusy(false);
  }

  return (
    <li className="flex items-center justify-between gap-4 py-3" data-testid={`computer-use-app-${app.bundleId}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium wrap-anywhere text-foreground">{app.name}</p>
        <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">{app.bundleId}</p>
        <SaveError message={error} />
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        aria-label={`Remove ${app.name}`}
        onClick={() => void remove()}
        data-testid={`computer-use-remove-${app.bundleId}`}
      >
        {busy ? 'Removing…' : 'Remove'}
      </Button>
    </li>
  );
}
