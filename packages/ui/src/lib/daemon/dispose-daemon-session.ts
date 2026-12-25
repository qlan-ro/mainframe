import { daemonWs } from './ws-client';
import { chatControllerRegistry } from '../../features/sessions/runtime/chat-controller-registry';
import { clearUrlTunnelConsumers } from '../../features/url-tab/tunnel-consumers';
import { parkDraftTerminals } from '../../store/worker-terminals';
import { resetAdapters } from '../../store/adapters';
import { invalidateSeedFetches } from '../../store/adapters-seed';
import { resetBootPrewarm } from '../../features/sessions/runtime/boot-chat-prewarm';
import { resetAcpFacadeClients } from './acp-clients';

/**
 * Bounded teardown of out-of-React singletons.
 * Called before a daemon switch (keyed remount) to drain all active state.
 * Terminals run on this Mac, not on the worker, so they go on.
 *
 * Each teardown is wrapped in its own try/catch so a failure in one step
 * never prevents the remaining steps from running — the switch must proceed.
 */
export function disposeDaemonSession(): void {
  try {
    daemonWs.disconnect();
  } catch (err) {
    console.warn('[disposeDaemonSession] daemonWs.disconnect failed', err);
  }

  try {
    resetBootPrewarm();
  } catch (err) {
    console.warn('[disposeDaemonSession] resetBootPrewarm failed', err);
  }

  try {
    chatControllerRegistry.disposeAll();
  } catch (err) {
    console.warn('[disposeDaemonSession] chatControllerRegistry.disposeAll failed', err);
  }

  try {
    // The shared per-(daemon, adapter) facade registry is keyed on the
    // active daemon, but a prompt sent mid-switch must never land on A's
    // socket — hard-clear it rather than waiting for the next resolve to
    // key past it.
    resetAcpFacadeClients();
  } catch (err) {
    console.warn('[disposeDaemonSession] resetAcpFacadeClients failed', err);
  }

  try {
    parkDraftTerminals();
  } catch (err) {
    console.warn('[disposeDaemonSession] parkDraftTerminals failed', err);
  }

  try {
    resetAdapters();
    invalidateSeedFetches();
  } catch (err) {
    console.warn('[disposeDaemonSession] adapters reset failed', err);
  }

  try {
    // Drop the registry only — never stop a tunnel here, or the stop would go
    // to the daemon we're leaving, not the one it actually runs on.
    clearUrlTunnelConsumers();
  } catch (err) {
    console.warn('[disposeDaemonSession] clearUrlTunnelConsumers failed', err);
  }
}
