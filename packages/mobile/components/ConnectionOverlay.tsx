import { DaemonOverlays } from './daemon/DaemonOverlays';

/**
 * Retired in favor of `DaemonOverlays`: connectivity is now per-server (status
 * keyed by server id), not a single global `daemonClient.connected` boolean.
 * Kept as a thin re-export so existing mount points and imports don't churn.
 */
export function ConnectionOverlay() {
  return <DaemonOverlays />;
}
