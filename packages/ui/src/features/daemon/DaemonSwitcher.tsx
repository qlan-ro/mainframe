/**
 * The nav rail's daemon switcher (bottom group): an account avatar with the
 * connection dot in its corner — name and address in the hint — that opens the
 * picker to the right. Owns the rename/remove dialog state.
 *
 * Status model, unchanged from the shipped switcher: only the active daemon
 * reflects live connection state; inactive ones read `connected`, since nothing
 * polls their health.
 */
import { useCallback, useState, useSyncExternalStore, type ComponentProps } from 'react';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { AddWorkerDialog, useOwnedProjects } from './AddWorkerDialog';
import { PersonalWorkerDialog } from './PersonalWorkerDialog';
import { WorkerProvidersDialog } from './WorkerProvidersDialog';
import { isPersonalSsh } from './personal-worker';
import { useWorkerDisconnect } from './use-worker-disconnect';
import { CloudMenuItem, CloudSignIn } from '../cloud/CloudAccess';
import { SignOutEverywhere } from '../cloud/SignOutEverywhere';
import { useCloudAccount } from '../cloud/account';
import { CircleUserRound } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
// Legacy island: ConnectionOverlay is the app-level window-state overlay; it
// ports with the window-states pass.
import { ConnectionOverlay } from '@/app/ConnectionOverlay';
import { useConnectionStatus } from '@/app/ConnectionStatusContext';
import { getAuthFailureSnapshot, subscribeAuthFailures } from '@/lib/daemon/auth-failure-store';
import { useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { parseRemoteUrl } from '@/features/daemon/pair-daemon';
import { AddRemoteDialog, type DialogMode } from './AddRemoteDialog';
import { DaemonUnreachableBody } from './DaemonUnreachableBody';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { useRestoreLastDaemon } from '@/features/daemon/use-restore-last-daemon';
import { ConnDot, type DaemonStatus } from './daemon-status';
import { DaemonMenuItems } from './DaemonMenuItems';
import { DaemonSmallDialog, type SmallDialogKind } from './DaemonSmallDialog';
import { WorkerProjectDialog } from '@/features/projects/placement/WorkerProjectDialog';

type DialogState = { kind: SmallDialogKind; target: DaemonMeta } | null;
type PairingState = { mode: DialogMode; target?: DaemonMeta } | null;

/** The registry loads asynchronously; until it does, the target is all we have. */
function targetToMeta(target: DaemonTarget): DaemonMeta {
  return { id: target.id, kind: target.kind, label: target.label, host: parseRemoteUrl(target.baseUrl).host };
}

// `props` carries what `DropdownMenuTrigger asChild` injects — onClick, ref, the
// aria wiring. Dropping it leaves a button that renders but never opens.
function SwitcherTrigger({
  meta,
  status,
  className,
  ...props
}: { meta: DaemonMeta; status: DaemonStatus } & ComponentProps<'button'>) {
  const profile = useCloudAccount((s) => s.account?.profile);
  return (
    // Same 38px / 10px-radius button as NavRailButton. The ConnDot stays INSIDE
    // the trigger: every e2e readiness wait looks for its aria-label there.
    <button
      type="button"
      data-testid="shell-rail-daemon"
      data-tut="daemon"
      aria-label={`Account and workers · ${meta.label}`}
      className={cn(
        'relative flex size-9.5 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors',
        'hover:bg-sidebar-accent hover:text-foreground focus-visible:focus-line data-[state=open]:bg-sidebar-accent',
        className,
      )}
      {...props}
    >
      {profile ? (
        <span
          className="flex size-6 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground"
          aria-label={profile.name}
        >
          {Array.from(profile.name)[0]?.toUpperCase()}
        </span>
      ) : (
        <CircleUserRound aria-hidden className="size-5 text-current" />
      )}
      <span className="absolute right-[7px] bottom-[7px] flex rounded-full ring-2 ring-sidebar">
        <ConnDot status={status} />
      </span>
      <span data-testid="shell-rail-daemon-label" className="sr-only">
        {meta.label}
      </span>
    </button>
  );
}

function hintFor(meta: DaemonMeta): string {
  return meta.host ? `${meta.label} · ${meta.host}` : meta.label;
}

export function DaemonSwitcher() {
  const host = useHost();
  const [ssh, setSsh] = useState<{ repair?: DaemonMeta }>();
  const [providersOf, setProvidersOf] = useState<string>();
  const [login, setLogin] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const closeLogin = useCallback(() => setLogin(false), []);
  const owned = useOwnedProjects();
  const [choosing, setChoosing] = useState(false);
  const closeChoice = useCallback(() => setChoosing(false), []);
  const registry = useDaemonRegistry();
  useRestoreLastDaemon(registry);
  useWorkerDisconnect(registry);
  const { target } = useActiveDaemon();
  const { state: connState } = useConnectionStatus();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [pairing, setPairing] = useState<PairingState>(null);

  const providersWorker = registry.daemons.find((d) => d.id === providersOf);
  const activeMeta = registry.daemons.find((d) => d.id === registry.activeId) ?? targetToMeta(target);

  // Re-derive every status whenever an auth-failure marker flips. statusOf reads
  // the markers from the snapshot itself, so its memo is keyed on it.
  const authSnapshot = useSyncExternalStore(subscribeAuthFailures, getAuthFailureSnapshot);

  const statusOf = useCallback(
    (id: string): DaemonStatus => {
      const isActive = id === registry.activeId;
      // A dead socket outranks a stale token: re-pairing can't reach the daemon.
      if (isActive && connState === 'disconnected') return 'unreachable';
      if (authSnapshot.failedIds.has(id)) return 'needs-repair';
      if (!isActive) return 'connected';
      return connState === 'connected' ? 'connected' : 'connecting';
    },
    [registry.activeId, connState, authSnapshot],
  );

  const handleSwitch = useCallback(
    (d: DaemonMeta) => void registry.switchTo(d.id).catch(() => mfToast.error('Couldn’t connect to ' + d.label)),
    [registry],
  );
  const handleSwitchLocal = useCallback(() => void registry.switchTo('local'), [registry]);
  const closeDialog = useCallback(() => setDialog(null), []);

  // Only when the ACTIVE daemon is remote and the socket is down — the local
  // disconnect case is owned by App's generic reconnect overlay.
  const showUnreachableOverlay = activeMeta.kind === 'remote' && connState === 'disconnected';

  const handleConfirm = useCallback(
    (label?: string) => {
      if (dialog == null) return;
      if (dialog.kind === 'rename' && label != null) void registry.rename(dialog.target.id, label);
      if (dialog.kind === 'remove') void registry.remove(dialog.target.id);
      setDialog(null);
    },
    [dialog, registry],
  );

  const addPersonal = () => (host.personalWorkers ? setSsh({}) : setPairing({ mode: 'add' }));

  return (
    <>
      <DropdownMenu>
        {/* Hint outside the trigger (a Tooltip root forwards nothing to the DOM). */}
        <Hint label={`Account and workers · ${hintFor(activeMeta)}`} side="right">
          <DropdownMenuTrigger asChild>
            <SwitcherTrigger meta={activeMeta} status={statusOf(registry.activeId)} />
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent side="right" align="end" className="w-80">
          <CloudMenuItem onSignIn={() => setLogin(true)} onSignOutEverywhere={() => setLeaving(true)} />
          <DaemonMenuItems
            daemons={registry.daemons}
            statusOf={statusOf}
            activeId={registry.activeId}
            onSwitch={handleSwitch}
            onRename={(d) => setDialog({ kind: 'rename', target: d })}
            onRepair={(d) => (isPersonalSsh(d.id) ? setSsh({ repair: d }) : setPairing({ mode: 'repair', target: d }))}
            onRemove={(d) => setDialog({ kind: 'remove', target: d })}
            onAddRemote={() => (owned ? setChoosing(true) : addPersonal())}
            addLabel={owned ? 'Add worker…' : undefined}
            onProviders={host.personalWorkers ? (d) => setProvidersOf(d.id) : undefined}
          />
        </DropdownMenuContent>
      </DropdownMenu>

      {choosing && (
        <AddWorkerDialog
          close={closeChoice}
          onPersonal={() => {
            setChoosing(false);
            addPersonal();
          }}
        />
      )}
      {ssh && (
        <PersonalWorkerDialog
          registry={registry}
          repair={ssh.repair}
          close={() => setSsh(undefined)}
          onPaired={(id) => {
            setSsh(undefined);
            setProvidersOf(id);
          }}
          pairByUrl={() => {
            setSsh(undefined);
            setPairing({ mode: 'add' });
          }}
        />
      )}
      {providersWorker && <WorkerProvidersDialog worker={providersWorker} close={() => setProvidersOf(undefined)} />}
      {login && <CloudSignIn close={closeLogin} />}
      {leaving && <SignOutEverywhere close={() => setLeaving(false)} />}
      <WorkerProjectDialog />
      {dialog != null && (
        <DaemonSmallDialog kind={dialog.kind} target={dialog.target} onClose={closeDialog} onConfirm={handleConfirm} />
      )}

      {/* onDone stays a no-op: the dialog fires it the instant pairing
            succeeds, then defers its own onClose ~800ms so the "Paired" notice
            stays visible. Closing here would collapse that grace window. */}
      <AddRemoteDialog
        open={pairing != null}
        mode={pairing?.mode ?? 'add'}
        target={pairing?.target}
        onClose={() => setPairing(null)}
        onDone={() => undefined}
      />

      <ConnectionOverlay open={showUnreachableOverlay}>
        <DaemonUnreachableBody target={activeMeta} onSwitchLocal={handleSwitchLocal} />
      </ConnectionOverlay>
    </>
  );
}
