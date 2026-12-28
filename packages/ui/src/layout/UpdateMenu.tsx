import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { useState } from 'react';
import { Download, RefreshCw, Settings, TriangleAlert, Clock } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { TitleBarButton } from './TitleBarButton';
import { UpdateAppRows, DownloadRing, type Restart } from './UpdateAppRows';

interface Props {
  app: UpdateStatus;
  clis: ProviderCliStatus[];
  restart: Restart;
  onAppAction: () => void;
}

type TriggerProps = Pick<Props, 'app' | 'clis' | 'restart'> & {
  /** How many updates failed. */
  failed: number;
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
  if (failed && !waiting) label = failed === 1 ? 'Update failed' : failed + ' updates failed';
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
          <Spinner aria-hidden />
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
  const manual = !cli.canUpdate || cli.update?.permissionDenied;
  const action = running ? '' : settings ? (manual ? 'See how' : 'See why') : error ? 'Try again' : 'Update';
  let detail = (cli.installedVersion ?? '?') + ' → ' + (cli.latestVersion ?? '?');
  if (!cli.canUpdate) detail += ' · update manually';
  if (error) detail = 'Failed: didn’t start';
  if (failed) detail = cli.update?.permissionDenied ? 'Failed: needs an administrator' : 'Failed';
  if (running) detail = 'Updating…';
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
    <DropdownMenuItem
      data-testid={'title-bar-update-cli-' + cli.adapterId}
      disabled={running}
      className="data-disabled:opacity-100"
      onSelect={select}
    >
      {running ? (
        <Spinner aria-hidden className="text-live!" />
      ) : failed || error ? (
        <TriangleAlert className="text-fail!" />
      ) : (
        <Download />
      )}
      <span className="min-w-0 flex-1">
        <FadeLabel>{name} CLI</FadeLabel>
        <FadeLabel className={cn('text-xs', !running && (failed || error) ? 'text-fail' : 'text-muted-foreground')}>
          {detail}
        </FadeLabel>
      </span>
      <span className="text-xs text-accent-ink">{action}</span>
    </DropdownMenuItem>
  );
}

export function UpdateMenu({ app, clis, ...props }: Props) {
  const [losses, setLosses] = useState<string>();
  const adapters = useAdapters();
  const nameOf = (id: string) => adapters.find((a) => a.id === id)?.name ?? id;
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const failed =
    (app.state === 'error' ? 1 : 0) + clis.filter((c) => c.update?.state === 'failed' || errors[c.adapterId]).length;
  const visible = app.state !== 'checking' && app.state !== 'not-available';
  const restarting = app.state === 'downloaded' && (!!props.restart.busy || props.restart.waiting);
  return (
    <DropdownMenu onOpenChange={(open) => setLosses(open ? restartLosses() : undefined)}>
      <Trigger restart={props.restart} app={app} clis={clis} failed={failed} nameOf={nameOf} />
      <DropdownMenuContent align="end" className="w-80" data-testid="title-bar-update-menu">
        {!restarting && <DropdownMenuLabel>Updates</DropdownMenuLabel>}
        {visible && <UpdateAppRows app={app} losses={losses} {...props} />}
        {restarting && !!clis.length && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Updates</DropdownMenuLabel>
          </>
        )}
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
