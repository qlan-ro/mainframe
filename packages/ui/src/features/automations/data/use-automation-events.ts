/**
 * useAutomationEvents — daemonWs.onEvent singleton subscription, patching the
 * automations store from the five `automation.*` WS events (contract §4) and
 * from the agent sessions that begin or stop waiting for the person.
 * Subscribes to `daemonWs` rather than `gateway.onEvent`: store patches only
 * matter once a live daemon exists to patch from.
 *
 * `automation.completed`/`automation.notification`/`notification.created`
 * are switched on (per the contract's five automation events, plus the
 * standalone run-less notification) but patch nothing: `use-automation-
 * toasts.ts` owns their user-facing behavior, and a completed run's terminal
 * status already lands via `automation.run.updated` — the daemon
 * sends that before the completion event.
 */
import { useEffect } from 'react';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { DaemonEvent } from '../contract';
import { useAutomationsStore } from './use-automations-store';

export function useAutomationEvents(): void {
  useEffect(() => {
    const s = useAutomationsStore.getState();
    return daemonWs.onEvent((event: DaemonEvent) => {
      switch (event.type) {
        case 'automation.run.updated':
          s.patchRun(event.run);
          break;
        case 'automation.interaction.created':
          s.addInteraction(event.interaction);
          break;
        case 'automation.interaction.resolved':
          s.resolveInteraction(event.interactionId);
          break;
        case 'chat.updated':
          s.noteAgentChat(event.chat);
          break;
        case 'automation.completed':
        case 'automation.notification':
        case 'notification.created':
          break;
        default:
          break;
      }
    });
  }, []);
}
