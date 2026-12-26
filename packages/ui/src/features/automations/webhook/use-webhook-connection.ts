/**
 * useWebhookConnection — whether the daemon answers a saved webhook trigger, and
 * the call that connects it.
 *
 * Only the register answer carries the signing secret. It stays in this
 * component's state: never in the draft, a store or a message.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSaveValue } from '@/features/credentials/use-save-value';
import type { WebhookRegistration } from '../contract';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';

export type WebhookConnectionState =
  | { kind: 'checking' }
  /** The daemon could not say whether the webhook is connected. */
  | { kind: 'unknown'; reason: string }
  | { kind: 'disconnected'; reason?: string }
  | { kind: 'connected'; registration: WebhookRegistration; secret: string | null; reason?: string };

function secretOf(registration: WebhookRegistration): string | null {
  const value = (registration as { secret?: unknown }).secret;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function useWebhookConnection(
  automationId: string,
  triggerId: string,
): { state: WebhookConnectionState; connecting: boolean; connect: () => void; check: () => void; consent: ReactNode } {
  const gateway = useAutomationsStore((s) => s.gateway);
  // The first connection saves a signing secret.
  const { save, explain, consent } = useSaveValue();
  const [state, setState] = useState<WebhookConnectionState>({ kind: 'checking' });
  const [connecting, setConnecting] = useState(false);
  const inFlight = useRef(false);

  async function check() {
    // A connection under way answers the same question, and with the secret.
    if (inFlight.current) return;
    setState({ kind: 'checking' });
    try {
      const { definition } = await gateway.getAutomation(automationId);
      if (inFlight.current) return;
      const trigger = definition.triggers.find((t) => t.id === triggerId);
      const registration = trigger?.kind === 'webhook' ? trigger.registration : undefined;
      setState(registration ? { kind: 'connected', registration, secret: null } : { kind: 'disconnected' });
    } catch (err) {
      setState({ kind: 'unknown', reason: explain(err) });
    }
  }

  async function connect() {
    if (inFlight.current) return;
    inFlight.current = true;
    setConnecting(true);
    try {
      const registration = await save(() => gateway.registerWebhook(automationId, triggerId));
      setState({ kind: 'connected', registration, secret: secretOf(registration) });
    } catch (err) {
      const reason = explain(err);
      setState((now) => (now.kind === 'connected' ? { ...now, reason } : { kind: 'disconnected', reason }));
    } finally {
      inFlight.current = false;
      setConnecting(false);
    }
  }

  useEffect(() => {
    void (useAutomationsNav.getState().takeWebhookToConnect(automationId, triggerId) ? connect() : check());
  }, [automationId, triggerId]);

  return { state, connecting, connect: () => void connect(), check: () => void check(), consent };
}
