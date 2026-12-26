import { useId, useState, useLayoutEffect } from 'react';
import { Download, LoaderCircle, RefreshCw, Settings, TriangleAlert, Clock } from 'lucide-react';
import type { ProviderCliStatus, UpdateStatus } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAdapters } from '@/store/adapters';
import { applyProviderCliUpdateStarted } from '@/store/cli-update';
import { useSettingsStore } from '@/store/settings';
import { openSettings } from '@/features/settings/open-settings';
import { restartLosses } from '@/features/chat/runtime/restart-losses';
import { updateProviderCli } from '@/lib/api/cli-update';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { TitleBarButton } from './TitleBarButton';
import { updateFailure } from './update-failure';

interface Props {
  app: UpdateStatus;
  clis: ProviderCliStatus[];
  restart: { busy: number | null; unreachable: boolean; waiting: boolean; setWaiting: (value: boolean) => void };
  onAppAction: () => void;
}

type TriggerProps = Pick<Props, 'app' | 'clis' | 'restart'> & {
  failed: boolean;
  nameOf: (id: string) => string;
};
function Trigger({ app, clis, restart, failed, nameOf }: TriggerProps) {
  const running = clis.find((c) => c.update?.state === 'running');
  const ready = app.state === 'downloaded';
  const percent = app.state === 'downloading' ? Math.round(app.percent) : null;
  let label =
    clis.length === 1 && clis[0]
      ? 'An update is available for ' + nameOf(clis[0].adapterId)
      : clis.length + ' updates available';
  if (running) label = 'Updating ' + nameOf(running.adapterId) + '…';
  if (app.state === 'available') label = 'Download Mainframe ' + app.version;
  if (ready) label = 'Restart Mainframe to finish installing version ' + app.version;
  if (percent !== null) label = 'Downloading Mainframe… ' + percent + '%';
  const waiting = ready && restart.waiting;
  const n = restart.busy;
  if (waiting)
    label =
      n === null
        ? 'Waiting for this Mac'
        : n === 0
          ? 'Restarting soon'
          : 'Restart pending, ' + n + (n === 1 ? ' session left' : ' sessions left');
  if (failed && !waiting) label = 'Update failed';
  return (
    <DropdownMenuTrigger asChild>
      <TitleBarButton testId="title-bar-update" label={label} className="relative">
        {waiting ? (
          <Clock className="size-4" />
        ) : failed ? (
          <TriangleAlert className="size-4 text-fail" />
        ) : percent !== null ? (
          <DownloadRing percent={percent} />
        ) : ready ? (
          <RefreshCw className="size-4" />
        ) : running ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <Download className="size-4" />
        )}
        {ready && !waiting && !failed && (
          <span
            data-testid="title-bar-update-dot"
            className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary ring-2 ring-sidebar"
          />
        )}
      </TitleBarButton>
    </DropdownMenuTrigger>
  );
}

function DownloadRing({ percent }: { percent: number }) {
  return (
    <svg viewBox="0 0 20 20" className="size-4 -rotate-90 fill-none stroke-current" strokeWidth="2">
      <circle cx="10" cy="10" r="8" opacity=".2" />
      <circle cx="10" cy="10" r="8" pathLength="100" strokeDasharray={percent + ' 100'} className="text-primary" />
    </svg>
  );
}

function appLabels(app: UpdateStatus, busy: boolean) {
  switch (app.state) {
    case 'available':
      return { action: 'Download', detail: 'Version ' + app.version };
    case 'downloaded':
      return { action: busy ? 'Restart now' : 'Restart', detail: 'Version ' + app.version };
    case 'error':
      return { action: 'Try again', detail: updateFailure(app.message) };
    case 'downloading':
      return { action: '', detail: 'Downloading… ' + Math.round(app.percent) + '%' };
    default:
      return { action: '', detail: '' };
  }
}

const QUIT_TO_FINISH = 'Can’t check for running sessions. Quit and reopen Mainframe to finish the update.';

function WaitRow({ restart, sessions, told }: Pick<Props, 'restart'> & { sessions: string; told: object }) {
  const { busy, waiting, setWaiting } = restart;
  return (
    <DropdownMenuItem
      data-testid="title-bar-update-wait"
      {...told}
      onSelect={(event) => {
        event.preventDefault();
        setWaiting(!waiting);
      }}
    >
      <Clock />
      <span>
        {waiting ? 'Don’t restart' : 'Restart when sessions finish'}
        <span className="block text-xs text-muted-foreground">
          {busy === null ? 'Waiting for this Mac' : busy ? sessions + ' left' : 'Restarting soon'}
        </span>
      </span>
    </DropdownMenuItem>
  );
}

/** Mounted when the menu opens, so it reads what is unsent then. */
function AppRows({ app, restart, onAppAction }: Omit<Props, 'clis'>) {
  const { busy, unreachable, waiting } = restart;
  const ready = app.state === 'downloaded';
  const sessions = busy + ' ' + (busy === 1 ? 'session' : 'sessions');
  const { detail, action } = appLabels(app, !!busy);
  const unknown = ready && busy === null;
  const [losses, setLosses] = useState<string>();
  useLayoutEffect(() => {
    if (ready) setLosses(restartLosses());
  }, [ready]);
  const lossesId = useId();
  const told = ready && losses ? { 'aria-describedby': lossesId } : {};
  return (
    <>
      {ready && losses && (
        <p id={lossesId} data-testid="title-bar-update-losses" className="px-2.5 py-1 text-xs text-warning">
          {losses}
        </p>
      )}
      {ready && (busy || waiting) ? <WaitRow restart={restart} sessions={sessions} told={told} /> : null}
      <DropdownMenuItem
        data-testid="title-bar-update-app"
        {...told}
        disabledReason={unknown ? (unreachable ? QUIT_TO_FINISH : 'Waiting for this Mac') : undefined}
        disabled={app.state === 'downloading'}
        onSelect={(event) => {
          event.preventDefault();
          onAppAction();
        }}
      >
        {ready ? <RefreshCw /> : app.state === 'error' ? <TriangleAlert className="text-fail!" /> : <Download />}
        <span className="flex-1">
          Mainframe<span className="block text-xs text-muted-foreground">{detail}</span>
          {ready && !!busy && <span className="block text-xs text-muted-foreground">{'Stops ' + sessions}</span>}
        </span>
        {!unknown && <span className="text-xs text-primary">{action}</span>}
      </DropdownMenuItem>
    </>
  );
}

function providerSettings(id: string) {
  useSettingsStore.getState().setSelectedProvider(id);
  openSettings('providers');
}

interface CliRowProps {
  cli: ProviderCliStatus;
  name: string;
  error: boolean;
  report: (error: boolean) => void;
}
function CliRow({ cli, name, error, report }: CliRowProps) {
  const port = useDaemonPort();
  const [starting, start] = useState(false);
  const running = starting || cli.update?.state === 'running';
  const failed = cli.update?.state === 'failed';
  const settings = failed || !cli.canUpdate;
  const action = running ? 'Updating…' : settings ? 'See why' : error ? 'Try again' : 'Update';
  let detail = (cli.installedVersion ?? '?') + ' → ' + (cli.latestVersion ?? '?');
  if (!cli.canUpdate) detail += ' · update manually';
  if (error) detail = 'Failed: the update didn’t start';
  if (failed)
    detail = cli.update?.permissionDenied
      ? 'Failed: needs an administrator'
      : 'Failed: the installer reported an error';
  function select(event: Event) {
    if (settings) return providerSettings(cli.adapterId);
    event.preventDefault();
    report(false);
    start(true);
    void updateProviderCli(cli.adapterId, port)
      .then(applyProviderCliUpdateStarted)
      .catch(() => report(true))
      .finally(() => start(false));
  }
  return (
    <DropdownMenuItem data-testid={'title-bar-update-cli-' + cli.adapterId} disabled={running} onSelect={select}>
      {running ? (
        <LoaderCircle className="animate-spin" />
      ) : failed || error ? (
        <TriangleAlert className="text-fail!" />
      ) : (
        <Download />
      )}
      <span className="min-w-0 flex-1 truncate">
        {name} CLI<span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <span className="text-xs text-primary">{action}</span>
    </DropdownMenuItem>
  );
}

export function UpdateMenu({ app, clis, ...props }: Props) {
  const adapters = useAdapters();
  const nameOf = (id: string) => adapters.find((a) => a.id === id)?.name ?? id;
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const failed = app.state === 'error' || clis.some((c) => c.update?.state === 'failed' || errors[c.adapterId]);
  return (
    <DropdownMenu>
      <Trigger restart={props.restart} app={app} clis={clis} failed={failed} nameOf={nameOf} />
      <DropdownMenuContent align="end" className="w-80" data-testid="title-bar-update-menu">
        <DropdownMenuLabel>Updates</DropdownMenuLabel>
        {app.state !== 'checking' && app.state !== 'not-available' && <AppRows app={app} {...props} />}
        {clis.map((cli) => (
          <CliRow
            key={cli.adapterId}
            cli={cli}
            name={nameOf(cli.adapterId)}
            error={!!errors[cli.adapterId]}
            report={(failed) => setErrors((prev) => ({ ...prev, [cli.adapterId]: failed }))}
          />
        ))}
        {!!clis.length && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              data-testid="title-bar-update-settings"
              onSelect={() => providerSettings(clis[0]?.adapterId ?? '')}
            >
              <Settings />
              Provider settings
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
