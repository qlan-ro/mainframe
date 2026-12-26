import { useState } from 'react';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { PERMISSION_MODES } from '@/features/chat/composer/config-toolbar/permission-modes';
import { useSettingsStore } from '@/store/settings';
import { updateProviderSettings } from '@/lib/api/settings';
import { PickerRow } from '../shared/PickerRow';
import { ToggleRow } from '../shared/ToggleRow';

export function SessionDefaults({ adapters, port }: { adapters: AdapterInfo[]; port: number }) {
  const providers = useSettingsStore((s) => s.providers);
  const { busy, error, save } = useDefaults(port, adapters);
  const supported = adapters.some((a) => a.capabilities.autoMode);
  const first = adapters.find((a) => a.capabilities.autoMode) ?? adapters[0];
  if (!first) return null;
  const mode = providers[first.id]?.defaultMode ?? 'default';
  const mixed = adapters.some(
    (a) =>
      (providers[a.id]?.defaultMode ?? 'default') !== (mode === 'auto' && !a.capabilities.autoMode ? 'default' : mode),
  );
  const plan = adapters.filter((a) => a.capabilities.planMode);
  return (
    <section>
      <h3 className="text-title font-semibold">New sessions</h3>
      <PickerRow
        label="Permissions"
        prefix="settings-permissions"
        current={mixed ? 'mixed' : mode}
        options={[
          ...(mixed ? [{ id: 'mixed' as const, label: 'Varies by provider' }] : []),
          ...PERMISSION_MODES.filter((m) => supported || m.id !== 'auto'),
        ]}
        disabled={busy}
        onSelect={(defaultMode) => {
          if (defaultMode !== 'mixed') void save({ defaultMode });
        }}
      />
      {!!plan.length && (
        <ToggleRow
          label="Start in Plan Mode"
          description="Ask for a plan before work begins."
          checked={plan.every((a) => providers[a.id]?.defaultPlanMode === 'true')}
          disabled={busy}
          testId="settings-plan-mode"
          onChange={(on) => void save({ defaultPlanMode: on ? 'true' : 'false' })}
        />
      )}
      {error && (
        <p role="alert" className="text-meta text-fail">
          {error}
        </p>
      )}
    </section>
  );
}

function useDefaults(port: number, adapters: AdapterInfo[]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function save(change: ProviderConfig) {
    setBusy(true);
    setError(undefined);
    const failed: string[] = [];
    await Promise.all(
      (change.defaultPlanMode ? adapters.filter((a) => a.capabilities.planMode) : adapters).map(async (a) => {
        const patch =
          change.defaultMode === 'auto' && !a.capabilities.autoMode ? { defaultMode: 'default' as const } : change;
        try {
          await updateProviderSettings(port, a.id, patch);
          const store = useSettingsStore.getState();
          store.setProviderConfig(a.id, { ...store.providers[a.id], ...patch });
        } catch {
          failed.push(a.name);
        }
      }),
    );
    if (failed.length) setError('Not saved for ' + failed.join(', ') + '. Try again.');
    setBusy(false);
  }
  return { busy, error, save };
}
