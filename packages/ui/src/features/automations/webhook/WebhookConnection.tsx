/** WebhookConnection — a saved webhook's address and secret, or that it isn't connected yet. */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatRelativeTime } from '@/features/sessions/view-model/relative-time';
import { LoadingLine } from '@/features/settings/panes/shared/LoadState';
import { useNow } from '@/lib/use-now';
import { LoadState } from '../parts/LoadState';
import { CopyRow } from './CopyRow';
import { useWebhookConnection, type WebhookConnectionState } from './use-webhook-connection';

function deliveryLine(lastDeliveryAt: string | null, now: number): string {
  if (!lastDeliveryAt) return 'No deliveries yet';
  const ts = Date.parse(lastDeliveryAt);
  // An unreadable stamp is still a delivery — showing it verbatim beats claiming none.
  return `Last delivery ${Number.isNaN(ts) ? lastDeliveryAt : formatRelativeTime(ts, now)}`;
}

interface PanelProps {
  connecting: boolean;
  onConnect: () => void;
  testId: string;
}

function Disconnected({ reason, connecting, onConnect, testId }: PanelProps & { reason?: string }) {
  if (connecting) return <LoadingLine label="Connecting the webhook…" />;
  return (
    <div role="status" className="flex flex-col items-start gap-2 text-xs">
      <div>
        <p className="font-semibold text-foreground">This webhook isn’t connected yet.</p>
        {reason && <p className="wrap-anywhere text-muted-foreground">{reason}</p>}
      </div>
      <Button size="xs" variant="outline" data-testid={`${testId}-retry`} onClick={onConnect}>
        Try again
      </Button>
    </div>
  );
}

type ConnectedProps = PanelProps & Extract<WebhookConnectionState, { kind: 'connected' }>;

function Connected({ registration, secret, reason, connecting, onConnect, testId }: ConnectedProps) {
  const now = useNow();
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
      <CopyRow name="Address" value={registration.url} testId={`${testId}-url`} />
      <p>Only the computer that runs this automation can reach it.</p>
      {secret ? (
        <>
          <CopyRow name="Secret" value={secret} testId={`${testId}-secret`} />
          <p>Sign every request with this secret. It is hidden when you leave this page, and you can show it again.</p>
        </>
      ) : (
        <Button
          size="xs"
          variant="outline"
          className="self-start text-foreground"
          data-testid={`${testId}-show-secret`}
          disabled={connecting}
          onClick={onConnect}
        >
          Show secret
        </Button>
      )}
      {reason && (
        <p role="alert" className="text-fail">
          Could not show the secret. {reason}
        </p>
      )}
      <p data-testid={`${testId}-delivery`}>{deliveryLine(registration.lastDeliveryAt, now)}</p>
    </div>
  );
}

export interface WebhookConnectionProps {
  automationId: string;
  triggerId: string;
  testId: string;
}

export function WebhookConnection({ automationId, triggerId, testId }: WebhookConnectionProps) {
  const { state, connecting, connect, check, consent } = useWebhookConnection(automationId, triggerId);
  const panel = { connecting, onConnect: connect, testId };

  function body(): ReactNode {
    if (state.kind === 'connected') return <Connected {...state} {...panel} />;
    if (state.kind === 'disconnected' || connecting)
      return <Disconnected reason={state.kind === 'disconnected' ? state.reason : undefined} {...panel} />;
    const error = state.kind === 'unknown' ? state.reason : null;
    return <LoadState what="the webhook" error={error} onRetry={check} testId={testId} />;
  }

  return (
    <div data-testid={testId} className="rounded-md border-[0.5px] border-border bg-card p-3">
      {body()}
      {consent}
    </div>
  );
}
