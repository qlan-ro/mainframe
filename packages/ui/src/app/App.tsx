/**
 * App — sessions shell (step 11). The REAL application root.
 *
 * App owns only the connection gate + the persistent status badge; once a port
 * is live it mounts AppShell wrapped in ActiveDaemonProvider. AppShell is given
 * `key={target.id}` so React REMOUNTS it on every daemon switch — no stale
 * per-session state leaks across targets.
 *
 * DaemonPortProvider is kept (port-keyed hooks under the sessions runtime still
 * consume it) and fed the active target's port.
 */
import { lazy, Suspense, useEffect } from 'react';
import { useConnectionState } from './useConnectionState';
import { daemonWs } from '../lib/daemon/ws-client';
import { installAdapterModelsSubscriber } from '@/store/adapters';
import { seedAdaptersFor } from '@/store/adapters-seed';
import { installProviderQuotaSubscriber } from '@/store/quota';
import { installArtifactPublishSubscriber } from '@/features/artifacts/artifact-publish-subscriber';
import { installPluginNotificationSubscriber } from '@/features/plugins/plugin-notifications';
import { installTaskStartSubscriber } from '@/features/tasks/task-start-subscriber';
import { seedQuota } from '@/store/quota-seed';
import { installAppUpdateSubscriber } from '@/store/app-update';
import { installProviderCliStatusSubscriber } from '@/store/cli-update';
import { seedProviderCliStatusesFor } from '@/store/cli-update-seed';
import { installPortTunnelSubscriber } from '@/store/port-tunnels';
import { seedPortTunnels } from '@/store/port-tunnels-seed';
import { initLspPort } from '../lib/lsp';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { DaemonPortProvider } from '../features/sessions/runtime/daemon-port-context';
import { installPresenceFollower } from '../features/daemon/follow-presence';
import { ActiveDaemonProvider, useActiveDaemon } from '../features/daemon/active-daemon-context';
import { MoveRunner } from '../features/session-moves/MoveRunner';
import { AppShell } from './AppShell';
import { reseedOnReconnect } from './reseed-on-reconnect';
import { ConnectionStatusProvider, useConnectionStatus } from './ConnectionStatusContext';
import { ConnectionOverlay } from './ConnectionOverlay';
import { useDelayedVisible } from '@/lib/use-delayed-visible';
import { OverlayScrollbars } from './OverlayScrollbars';
import { ThemeEffect } from './ThemeEffect';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';

const AppToaster = lazy(() => import('./AppToaster'));
const ToastDetailsHost = lazy(() =>
  import('@/components/overlays/ToastDetailsHost').then((m) => ({ default: m.ToastDetailsHost })),
);

/**
 * Inner shell — must run inside ActiveDaemonProvider so it can read the active
 * target for the key prop and DaemonPortProvider port.
 *
 * `fallbackPort` is the port resolved by useConnectionState and is used when the
 * active target URL has port 0 (the default singleton value before the first
 * health success seeds it). This ensures the initial local boot path passes the
 * correct port to DaemonPortProvider even when setActiveDaemon hasn't fired yet.
 *
 * Post-boot disconnect overlay lives here (not in App) so useActiveDaemon() is
 * in scope. It is suppressed when the active daemon is REMOTE — the remote case
 * is shown by OfflineWorker, over the open session alone.
 */
function DaemonGatedShell({ fallbackPort, failure }: { fallbackPort: number; failure: string | null }) {
  const { target } = useActiveDaemon();
  const { state } = useConnectionStatus();
  const parsedUrl = new URL(target.baseUrl);
  const urlPort = parsedUrl.port ? Number(parsedUrl.port) : 0;
  // Fall back to the health-resolved port when the active target URL has port 0
  // (singleton not yet seeded by useConnectionState's first health success).
  const activePort = urlPort > 0 ? urlPort : fallbackPort;

  useEffect(() => {
    if (activePort <= 0 || state !== 'connected') return;
    const run = () => {
      if (!localStorage.getItem('history-limits:' + target.id)) return;
      void import('@/features/settings/panes/general/history-limits').then(({ runDaily }) =>
        runDaily(activePort, target.id),
      );
    };
    const timer = window.setInterval(run, 60_000);
    return () => window.clearInterval(timer);
  }, [activePort, state, target.id]);

  // Only show the generic reconnect overlay for LOCAL daemon disconnects.
  // REMOTE disconnects are handled by OfflineWorker.
  const showReconnectOverlay = target.kind === 'local' && state !== 'connected';

  // Daemon switch / first port: reset baseline + reseed.
  useEffect(() => {
    if (activePort <= 0) return;
    seedAdaptersFor(activePort);
    seedQuota(activePort);
    seedProviderCliStatusesFor(activePort);
    seedPortTunnels(activePort);
  }, [activePort]);

  useEffect(() => installTaskStartSubscriber(activePort), [activePort]);

  // Transparent reconnect (same-port daemon restart): reseed off the WS reconnect signal —
  // the exact analogue of desktop's loadData-on-subscribeConnection. The [activePort] effect
  // ALONE misses this because useConnectionState's port is set once and never reset on
  // disconnect, and disposeDaemonSession only runs on a user-initiated switch. The boot
  // connect is not a reconnect (see reseedOnReconnect): the effect above already seeded.
  useEffect(
    () =>
      reseedOnReconnect(daemonWs, () => {
        if (activePort <= 0) return;
        seedAdaptersFor(activePort);
        seedQuota(activePort);
        seedProviderCliStatusesFor(activePort);
        seedPortTunnels(activePort);
      }),
    [activePort],
  );

  return (
    <DaemonPortProvider port={activePort}>
      <AppShell key={target.id} port={activePort} />
      <ConnectionOverlay open={showReconnectOverlay} subtitle={failure ?? undefined} />
    </DaemonPortProvider>
  );
}

/** The startup card shows only when the daemon takes longer than this, so a quick connect never flashes it. */
export const STARTUP_CARD_DELAY_MS = 200;
/** Once shown, it stays this long, so a connect landing just after the delay does not flicker it. */
export const STARTUP_CARD_MIN_VISIBLE_MS = 300;

export function App() {
  const { state, daemonStatus, failure, port, ready } = useConnectionState();
  const showStartupCard = useDelayedVisible(!(ready && port != null), {
    delay: STARTUP_CARD_DELAY_MS,
    minVisible: STARTUP_CARD_MIN_VISIBLE_MS,
  });

  const painted = useAfterFirstPaint();

  // Wire the WS client to the port once available (AppShell's router subscribes).
  // The port useEffect handles the initial local boot connection; switchTo handles
  // subsequent daemon switches.
  useEffect(() => {
    if (port == null) return;
    daemonWs.setPort(port);
    daemonWs.connect();
    // Hand the daemon port to the LSP singleton (constructed with port=0);
    // without this every ensureClient targets ws://127.0.0.1:0 and fails.
    void initLspPort();
  }, [port]);

  // Always-on adapter-catalog subscriber (adapter.models.updated). Mounted once at the
  // app root so a warm-mount thread updates when the daemon's post-backfill probe fires.
  useEffect(() => installAdapterModelsSubscriber(), []);

  // Always-on provider-quota subscriber (provider.quota.updated). Account-wide,
  // chatId-less — mounted once so a push is never missed by a late-mounting card.
  useEffect(() => installProviderQuotaSubscriber(), []);
  useEffect(() => installArtifactPublishSubscriber(), []);
  useEffect(() => installPluginNotificationSubscriber(), []);

  // Always-on provider-CLI-update subscriber (provider.cli.updated). Mounted once so an
  // update's progress lines are never missed by a late-mounting Settings pane.
  useEffect(() => installProviderCliStatusSubscriber(), []);

  useEffect(() => installAppUpdateSubscriber(), []);
  useEffect(() => installPresenceFollower(), []);

  // Always-on port-tunnel subscriber (tunnel:status, `port:*` labels). Chips
  // mount and unmount with the messages that hold them, so the store — not a
  // component — has to be the thing listening.
  useEffect(() => installPortTunnelSubscriber(), []);

  return (
    <MfErrorBoundary>
      <div className="flex h-screen flex-col bg-sidebar text-foreground font-sans">
        <ThemeEffect />
        <OverlayScrollbars />
        <ConnectionStatusProvider value={{ state, daemonStatus }}>
          {/* Gate the data shell on `ready` (first successful /health), not merely
              on a known port — the sidecar opens its port before it accepts
              requests, so mounting on port-known alone races the initial REST
              loads. `ready` latches, so a later blip won't unmount the shell. */}
          {ready && port != null ? (
            <ActiveDaemonProvider>
              <MoveRunner />
              <DaemonGatedShell fallbackPort={port} failure={failure} />
            </ActiveDaemonProvider>
          ) : (
            // The window ground until the shell exists.
            <div className="flex-1 bg-sidebar" />
          )}
        </ConnectionStatusProvider>
        {/* Over the ground, and over the shell once it mounts, until its minimum has passed:
            shown only when the wait outlasts the delay, so a quick connect never draws it. */}
        <ConnectionOverlay
          open={showStartupCard}
          testId="app-waiting-daemon"
          title="Starting up…"
          subtitle={failure ?? 'Connecting to the daemon. This only takes a moment.'}
        />
        {painted && (
          <Suspense fallback={null}>
            <AppToaster />
            <ToastDetailsHost />
          </Suspense>
        )}
      </div>
    </MfErrorBoundary>
  );
}
