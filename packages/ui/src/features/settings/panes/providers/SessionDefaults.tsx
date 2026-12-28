import { useState, type ReactNode } from 'react';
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

type DefaultsProps = { adapters: AdapterInfo[]; port: number };

/** What every new session starts with. `children` are the rows above permissions. */
export function SessionDefaults({ children, ...props }: DefaultsProps & { children?: ReactNode }) {
  return (
    <section className="[&:not(:has([data-setting-row]))]:hidden">
      <h3 className="text-label font-medium text-muted-foreground">New sessions</h3>
      <p className="mt-0.5 text-meta text-muted-foreground">The same for every provider.</p>
      {children}
      <Defaults {...props} />
    </section>
  );
}

function Defaults({ adapters, port }: DefaultsProps) {
  const providers = useSettingsStore((s) => s.providers);
  const { busy, errors, save } = useDefaults(port, adapters);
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
    <>
      <PickerRow
        label="Permissions"
        error={errors.permissions}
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
      {!!plan.length && <PlanDefault error={errors.plan} plan={plan} busy={busy} save={save} />}
    </>
  );
}

function PlanDefault({
  error,
  plan,
  busy,
  save,
}: {
  error?: string;
  plan: boolean[];
  busy: boolean;
  save: (change: ProviderConfig) => Promise<void>;
}) {
  const label = 'Start in Plan Mode';
  const description = 'The agent plans first. You can turn it off mid-session.';
  const change = (on: boolean) => void save({ defaultPlanMode: on ? 'true' : 'false' });
  if (plan.some(Boolean) && !plan.every(Boolean))
    return (
      <PickerRow
        label={label}
        error={error}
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
      error={error}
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
  const [errors, setErrors] = useState<{ permissions?: string; plan?: string }>({});
  async function save(change: ProviderConfig) {
    setBusy(true);
    const key = change.defaultPlanMode ? 'plan' : 'permissions';
    setErrors((old) => ({ ...old, [key]: undefined }));
    const failed: string[] = [];
    const sameWorker = sameWorkerCheck();
    const targets = change.defaultPlanMode ? adapters.filter((a) => a.capabilities.planMode) : adapters;
    await Promise.all(
      targets.map(async (a) => {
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
          const detail = targets.length === 1 ? '' : a.name + ' kept ' + current + '. ';
          failed.push(detail + saveErrorMessage(reason));
        }
      }),
    );
    if (sameWorker() && failed.length) setErrors((old) => ({ ...old, [key]: failed.join(' ') }));
    setBusy(false);
  }
  return { busy, errors, save };
}
