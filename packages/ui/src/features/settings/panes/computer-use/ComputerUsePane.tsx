import { SearchItem } from '../shared/SearchItem';
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useRef, useState } from 'react';
import type { ComputerState } from '@qlan-ro/mainframe-types';
import { useComputerHost } from '@/features/computer-use/use-computer';
import { useHelperApp } from '@/features/computer-use/use-helper-app';
import { updateGeneralSettings } from '@/lib/api/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { errorMessage } from '@/lib/error-message';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { saveErrorMessage } from '../shared/SaveError';
import { ToggleRow } from '../shared/ToggleRow';
import { AlwaysAllowedApps } from './AlwaysAllowedApps';
import { HelperStatus } from './HelperStatus';
import { ModelRow } from './ModelRow';
import { standingOf } from './computer-model';

/** The daemon looks for the helper every 3 seconds. */
const HELPER_START_MS = 10_000;

/** Only a connected helper can say which apps are always allowed. */
const AWAY: ComputerState['state'][] = ['off', 'helperMissing', 'helperIncompatible', 'unconfirmed'];

const pictures = (receiver: string | undefined) =>
  receiver
    ? `Pictures of the app’s window go to ${receiver} and stay in the transcript of the session it works in. Its report goes to the provider of the session that asked.`
    : 'Pictures of the app’s window go to the session’s provider and stay in its transcript.';

const MODEL_FACTS = [
  'If you change the model, running sessions follow when their agent next starts.',
  'Temporary sessions and side chats always use their own model.',
];

const FACTS = [
  'When an agent uses an app’s menu, that app can come to the front for up to a second.',
  'In a browser, an agent can act on the sites where you’re signed in.',
  'Always blocked: Mainframe and its helper, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, System Settings and password managers.',
  'Automations can’t use it.',
];

export function ComputerUsePane({ port }: { port: number }) {
  const { host, error, refresh } = useComputerHost();
  if (error)
    return (
      <StateRow
        state="failed"
        message="Couldn’t load Computer Use"
        reason={errorMessage(error)}
        onRetry={refresh}
        testId="computer-use-retry"
      />
    );
  if (!host)
    return (
      <StateRow state="loading" message="Loading Computer Use…" onRetry={refresh} testId="computer-use-loading-retry" />
    );
  if (!host.supported)
    return (
      <p className="text-sm text-muted-foreground" data-testid="computer-use-unsupported">
        Computer Use needs a Mac of your own as the worker. This worker can’t have it.
      </p>
    );
  return <SupportedPane port={port} state={host.state} />;
}

function SupportedPane({ port, state }: { port: number; state: ComputerState }) {
  const { enabled: isSet, model } = useSettingsStore((s) => s.general.computerUse);
  const standing = standingOf(model, useAdapters());
  const mac = useDaemonIsLocal() ? 'this Mac' : 'that Mac';
  const app = useHelperApp();
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (!starting) return;
    const timer = setTimeout(() => setStarting(false), HELPER_START_MS);
    return () => clearTimeout(timer);
  }, [starting]);
  const last = useRef(state.state);
  useEffect(() => {
    if (last.current !== 'off' && state.state === 'off') setStarting(false);
    last.current = state.state;
  }, [state.state]);
  // A no in the helper's panel switches it off too.
  const enabled = isSet && (state.state !== 'off' || starting);
  return (
    <div data-testid="settings-pane-computer-use" className="flex flex-col">
      <section className="flex flex-col gap-1 pb-5">
        <SearchItem words="Let agents use apps on this Mac that Mac control screenshots">
          <ComputerSwitch port={port} mac={mac} enabled={enabled} onSwitched={setStarting} />

          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
            {[
              pictures(standing?.missing ? undefined : standing?.receiver),
              ...(enabled ? MODEL_FACTS : []),
              ...FACTS,
            ].map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </SearchItem>
        {enabled && <ModelRow port={port} />}
        {enabled && <HelperStatus state={state} app={app} starting={starting} mac={mac} />}
      </section>
      {enabled && !AWAY.includes(state.state) && (
        <SearchItem words="Always allowed apps">
          <AlwaysAllowedApps />
        </SearchItem>
      )}
    </div>
  );
}

interface SwitchProps {
  port: number;
  mac: string;
  enabled: boolean;
  onSwitched: (enabled: boolean) => void;
}

function ComputerSwitch({ port, mac, enabled, onSwitched }: SwitchProps) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  async function save(next: boolean) {
    if (saving.current) return;
    saving.current = true;
    setPending(next);
    setError(null);
    const sameWorker = sameWorkerCheck();
    try {
      await updateGeneralSettings(port, { computerUse: { enabled: next } });
      if (!sameWorker()) return;
      useSettingsStore.getState().patchGeneral({ computerUse: { enabled: next } });
      onSwitched(next);
    } catch (e: unknown) {
      setError(saveErrorMessage(e));
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  return (
    <ToggleRow
      label={`Let agents use apps on ${mac}`}
      description="An agent can see and control one app at a time, after you allow it there."
      checked={pending ?? enabled}
      disabled={pending !== null}
      error={error}
      onChange={(next) => void save(next)}
      testId="computer-use-enabled"
    />
  );
}
