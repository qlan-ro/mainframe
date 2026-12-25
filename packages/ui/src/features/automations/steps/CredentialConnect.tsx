/**
 * CredentialConnect — "Connect <service>…" once per service, then a
 * connected pill with a disconnect affordance (ts153 wf2-stepconfig.jsx
 * `WfCredentialField`, ported onto the real `useAutomationsStore`
 * credentials list + `AutomationsGateway` routes).
 *
 * Dispatches to the real per-provider connect flow: `GithubCredentialConnect`
 * (a pasted token always, plus device flow once a GitHub App client ID is
 * configured) for `github`, `TokenCredentialField` (a pasted token, real
 * since the 2026-08-19 provider-connections plan — no more
 * `placeholder-token-<service>`) for everything else. `onChange` patches the
 * OWNING step's `credential` field (top-level on `RunActionStep`, not inside
 * `params` — contract §1) with the label, or `undefined` on disconnect.
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import { removalText } from '@/features/credentials/problems';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { requestConfirm } from '@/lib/confirm-bridge';
import { workerInSentence } from '@/lib/daemon/local-target';
import { onFirstClick } from '@/lib/first-click';
import { mfToast } from '@/lib/toast';
import { useAutomationsStore } from '../data/use-automations-store';
import { GithubCredentialConnect } from './GithubCredentialConnect';
import { providerDisplayName } from './provider-copy';
import { TokenCredentialField } from './TokenCredentialField';

export interface CredentialConnectProps {
  /** The credential's storage label. */
  service: string;
  displayName?: string;
  /** Only this step uses the credential. */
  ownToStep?: boolean;
  /** False while the step does not name the credential, so a run would not send it. */
  inUse?: boolean;
  onChange: (label: string | undefined) => void;
  testId: string;
}

function whatStops(service: string, displayName: string, ownToStep: boolean): string {
  if (ownToStep) return 'This step stops working until you connect it again.';
  const users =
    service === 'github' ? 'Every automation that uses it, and GitHub task sync,' : 'Every automation that uses it';
  return `${users} will stop working there until you connect ${displayName} again.`;
}

export function CredentialConnect({
  service,
  displayName = providerDisplayName(service),
  ownToStep = false,
  inUse = true,
  onChange,
  testId,
}: CredentialConnectProps) {
  const credentials = useAutomationsStore((s) => s.credentials);
  const gateway = useAutomationsStore((s) => s.gateway);
  const removeCredential = useAutomationsStore((s) => s.removeCredential);
  const worker = workerLabel(useActiveWorkerId());
  const [busy, setBusy] = useState(false);
  const connected = inUse && credentials.includes(service);

  async function disconnect() {
    if (busy) return;
    const confirmed = await requestConfirm({
      title: `Disconnect ${displayName}?`,
      body: `This deletes the saved login from ${workerInSentence(worker)}. ${whatStops(service, displayName, ownToStep)}`,
      confirmLabel: 'Disconnect',
      destructive: true,
      testid: `${testId}-disconnect-confirm`,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await gateway.deleteCredential(service);
      removeCredential(service);
      onChange(undefined);
    } catch (err) {
      mfToast.error(`Could not disconnect ${displayName}`, {
        description: removalText(err, worker),
      });
    } finally {
      setBusy(false);
    }
  }

  if (connected) {
    return (
      <span
        data-testid={`${testId}-connected`}
        className="inline-flex h-[28px] items-center gap-1.5 rounded-full border-[0.5px] border-success/40 bg-success/10 pl-2.5 pr-1"
      >
        <span className="size-1.5 rounded-full bg-success" aria-hidden />
        <span className="text-xs text-foreground">{displayName}</span>
        <button
          type="button"
          data-testid={`${testId}-disconnect`}
          onClick={onFirstClick(() => void disconnect())}
          disabled={busy}
          aria-label={`Disconnect ${displayName}`}
          className="flex size-[18px] shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/10 dark:hover:bg-white/10"
        >
          <X size={10} aria-hidden />
        </button>
      </span>
    );
  }

  if (service === 'github') {
    return <GithubCredentialConnect onChange={onChange} testId={testId} />;
  }
  return <TokenCredentialField service={service} displayName={displayName} onChange={onChange} testId={testId} />;
}
