import { FieldMessage } from '@/components/ui/field-feedback';
import { useState } from 'react';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { PERMISSION_MODES, permissionLabel } from '@/features/chat/composer/config-toolbar/permission-modes';
import { useSettingsStore } from '@/store/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateProviderSettings } from '@/lib/api/settings';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';
import { ToggleRow } from '../shared/ToggleRow';

function autoDescription(fallback: string[]) {
  if (fallback.length > 2) return 'Providers without Auto use Interactive.';
  return fallback.map((name) => name + ' uses Interactive.').join(' ');
}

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
  const fallback = adapters.filter((a) => !a.capabilities.autoMode).map((a) => a.name);
  const plan = adapters.filter((a) => a.capabilities.planMode).map((a) => providers[a.id]?.defaultPlanMode === 'true');
  return (
    <section>
      <h3 className="text-label font-medium text-muted-foreground">New sessions</h3>
      <PickerRow
        label="Permissions"
        prefix="settings-permissions"
        current={mixed ? 'mixed' : mode}
        options={[
          ...(mixed ? [{ id: 'mixed' as const, label: 'Varies by provider' }] : []),
          ...PERMISSION_MODES.filter((m) => supported || m.id !== 'auto').map((m) =>
            m.id === 'auto' && fallback.length
              ? {
                  ...m,
                  description: m.description + '. ' + autoDescription(fallback),
                }
              : m,
          ),
        ]}
        disabled={busy}
        onSelect={(defaultMode) => {
          if (defaultMode !== 'mixed') void save({ defaultMode });
        }}
      />
      {!!plan.length && <PlanDefault plan={plan} busy={busy} save={save} />}
      <FieldMessage error={error} />
    </section>
  );
}

function PlanDefault({
  plan,
  busy,
  save,
}: {
  plan: boolean[];
  busy: boolean;
  save: (change: ProviderConfig) => Promise<void>;
}) {
  const label = 'Start in Plan Mode';
  const description = 'Ask for a plan before work begins.';
  const change = (on: boolean) => void save({ defaultPlanMode: on ? 'true' : 'false' });
  if (plan.some(Boolean) && !plan.every(Boolean))
    return (
      <PickerRow
        label={label}
        description={description}
        current="mixed"
        prefix="settings-plan-mode"
        disabled={busy}
        options={[
          { id: 'mixed', label: 'Varies by provider' },
          { id: 'on', label: 'On' },
          { id: 'off', label: 'Off' },
        ]}
        onSelect={(value) => {
          if (value !== 'mixed') change(value === 'on');
        }}
      />
    );
  return (
    <ToggleRow
      label={label}
      description={description}
      checked={plan.every(Boolean)}
      disabled={busy}
      testId="settings-plan-mode"
      onChange={change}
    />
  );
}

function useDefaults(port: number, adapters: AdapterInfo[]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function save(change: ProviderConfig) {
    setBusy(true);
    setError(undefined);
    const failed: string[] = [];
    const sameWorker = sameWorkerCheck();
    await Promise.all(
      (change.defaultPlanMode ? adapters.filter((a) => a.capabilities.planMode) : adapters).map(async (a) => {
        const patch =
          change.defaultMode === 'auto' && !a.capabilities.autoMode ? { defaultMode: 'default' as const } : change;
        try {
          await updateProviderSettings(port, a.id, patch);
          if (!sameWorker()) return;
          const store = useSettingsStore.getState();
          store.setProviderConfig(a.id, { ...store.providers[a.id], ...patch });
        } catch (reason) {
          const saved = useSettingsStore.getState().providers[a.id];
          const current = change.defaultMode
            ? permissionLabel(saved?.defaultMode ?? 'default')
            : saved?.defaultPlanMode === 'true'
              ? 'on'
              : 'off';
          failed.push('Not saved for ' + a.name + '. Still ' + current + '. ' + saveErrorMessage(reason));
        }
      }),
    );
    if (failed.length) setError(failed.join(' '));
    setBusy(false);
  }
  return { busy, error, save };
}
