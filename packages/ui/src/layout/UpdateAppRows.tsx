/** Mainframe's own rows in the update menu: one for the download, two once a restart would stop sessions. */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Clock, Download, RefreshCw, TriangleAlert, X } from 'lucide-react';
import type { UpdateStatus } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { sessionStatus } from '@/features/sessions/view-model/session-status';
import { useHost } from '@/lib/host';
import { updateFailure } from './update-failure';

export interface Restart {
  busy: number | null;
  unreachable: boolean;
  waiting: boolean;
  setWaiting: (value: boolean) => void;
}

interface Props {
  app: UpdateStatus;
  restart: Restart;
  onAppAction: () => void;
  /** What a restart would lose, in words. */
  losses?: string;
}

const QUIT_TO_FINISH = 'Can’t check for running sessions. Quit and reopen Mainframe to finish the update.';

export function DownloadRing({ percent }: { percent: number }) {
  return (
    <svg viewBox="0 0 20 20" className="size-4 -rotate-90 fill-none stroke-current" strokeWidth="2">
      <circle cx="10" cy="10" r="8" opacity=".2" />
      <circle cx="10" cy="10" r="8" pathLength="100" strokeDasharray={percent + ' 100'} className="text-primary" />
    </svg>
  );
}

function useInstalledVersion() {
  const { app } = useHost();
  const [version, setVersion] = useState<string>();
  useEffect(() => {
    let live = true;
    app.getInfo().then(
      (info) => live && setVersion(info.version),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [app]);
  return version;
}

/** How many of this computer's `busy` sessions wait for the person, as the sidebar knows them. */
function useNeedsYou(busy: number) {
  return useWorkerSessions((s) => {
    const items = s.workers.local?.items ?? [];
    return Math.min(busy, items.filter(({ custom }) => sessionStatus(custom) === 'needs-you').length);
  });
}

function waitTitle(busy: number | null) {
  if (busy === null) return 'Waiting for this Mac';
  if (!busy) return 'Restarting soon';
  return busy === 1 ? 'Restarts after 1 session finishes' : `Restarts after ${busy} sessions finish`;
}

const keepOpen = (act: () => void) => (event: Event) => {
  event.preventDefault();
  act();
};

function progress(busy: number, needsYou: number) {
  const running = busy - needsYou;
  return [
    running && `${running} ${running === 1 ? 'is' : 'are'} running`,
    needsYou && `${needsYou} ${needsYou === 1 ? 'needs' : 'need'} you`,
  ]
    .filter(Boolean)
    .join(', ');
}

function stops(busy: number | null) {
  if (!busy) return undefined;
  return busy === 1 ? 'Stops 1 session' : busy === 2 ? 'Stops both sessions' : `Stops all ${busy} sessions`;
}

function Text({ title, detail }: { title: string; detail?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      {title}
      {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
    </span>
  );
}

type RestartRowsProps = Omit<Props, 'app' | 'losses'> & { version: string; told: object; warning: ReactNode };

function RestartRows({ version, restart, onAppAction, told, warning }: RestartRowsProps) {
  const { busy, unreachable, waiting, setWaiting } = restart;
  const needsYou = useNeedsYou(busy ?? 0);
  const wait = (
    <DropdownMenuItem
      key="wait"
      data-testid="title-bar-update-wait"
      {...told}
      onSelect={keepOpen(() => setWaiting(!waiting))}
    >
      {waiting ? <X /> : <Clock />}
      <Text
        title={waiting ? 'Don’t restart' : 'Restart when sessions finish'}
        detail={!waiting && busy ? progress(busy, needsYou) : undefined}
      />
    </DropdownMenuItem>
  );
  const now = (
    <DropdownMenuItem
      key="now"
      data-testid="title-bar-update-app"
      {...told}
      disabledReason={busy === null ? (unreachable ? QUIT_TO_FINISH : 'Waiting for this Mac') : undefined}
      onSelect={keepOpen(onAppAction)}
    >
      <RefreshCw />
      <Text title="Restart now" detail={stops(busy)} />
    </DropdownMenuItem>
  );
  return (
    <>
      <DropdownMenuLabel>{waiting ? waitTitle(busy) : `Mainframe ${version} is ready`}</DropdownMenuLabel>
      {warning}
      {waiting ? [now, wait] : [wait, now]}
    </>
  );
}

function rowOf(app: UpdateStatus, installed?: string) {
  switch (app.state) {
    case 'available':
      return {
        icon: <Download />,
        detail: installed ? `${installed} → ${app.version}` : 'Version ' + app.version,
        end: 'Download',
      };
    case 'downloading': {
      const percent = Math.round(app.percent);
      return { icon: <DownloadRing percent={percent} />, detail: 'Downloading…', end: percent + '%' };
    }
    case 'downloaded':
      return {
        icon: <RefreshCw />,
        detail: `Ready · ${installed ? installed + ' → ' : ''}${app.version}`,
        end: 'Restart',
      };
    case 'error':
      return {
        icon: <TriangleAlert className="text-fail!" />,
        detail: <span className="text-fail">{updateFailure(app.message)}</span>,
        end: 'Try again',
      };
    default:
      return null;
  }
}

function StatusRow({ app, restart, onAppAction, told }: Omit<Props, 'losses'> & { told: object }) {
  const row = rowOf(app, useInstalledVersion());
  if (!row) return null;
  const unknown = app.state === 'downloaded' && restart.busy === null;
  const downloading = app.state === 'downloading';
  return (
    <DropdownMenuItem
      data-testid="title-bar-update-app"
      {...told}
      disabledReason={unknown ? (restart.unreachable ? QUIT_TO_FINISH : 'Waiting for this Mac') : undefined}
      disabled={downloading}
      className="data-disabled:opacity-100"
      onSelect={keepOpen(onAppAction)}
    >
      {row.icon}
      <Text title="Mainframe" detail={row.detail} />
      {!unknown && (
        <span className={downloading ? 'text-xs text-muted-foreground tabular-nums' : 'text-xs text-accent-ink'}>
          {row.end}
        </span>
      )}
    </DropdownMenuItem>
  );
}

export function UpdateAppRows({ losses, ...props }: Props) {
  const { app, restart } = props;
  const lossesId = useId();
  const ready = app.state === 'downloaded';
  const told = ready && losses ? { 'aria-describedby': lossesId } : {};
  const warning = ready && losses && (
    <p id={lossesId} data-testid="title-bar-update-losses" className="px-2.5 py-1 text-xs text-warning">
      {losses}
    </p>
  );
  if (ready && (restart.busy || restart.waiting))
    return <RestartRows version={app.version} {...props} told={told} warning={warning} />;
  return (
    <>
      {warning}
      <StatusRow {...props} told={told} />
    </>
  );
}
