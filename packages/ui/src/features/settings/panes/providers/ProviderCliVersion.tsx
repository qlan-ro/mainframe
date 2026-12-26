import { RowMenu } from '../shared/SettingRow';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useCallback, useState, type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import type { CliInstallMethod, ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useProviderCliStatus, applyProviderCliStatus, applyProviderCliUpdateStarted } from '@/store/cli-update';
import { checkProviderCliUpdate, updateProviderCli } from '@/lib/api/cli-update';
import { ProviderCliOutput } from './ProviderCliOutput';
import { ProviderCliManualCommand } from './ProviderCliManualCommand';

interface ProviderCliVersionProps {
  header?: (version: ReactNode) => ReactNode;
  edit?: () => void;
  port: number;
  adapterId: string;
}

const INSTALL_METHOD_LABEL: Record<CliInstallMethod, string> = {
  homebrew: 'Homebrew',
  npm: 'npm',
  pnpm: 'pnpm',
  bun: 'Bun',
  native: 'native installer',
  unknown: 'unknown install',
};

function useUpdate(port: number, adapterId: string) {
  const status = useProviderCliStatus(adapterId);
  const [checking, setChecking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleCheck = useCallback(() => {
    setChecking(true);
    setActionError(null);
    checkProviderCliUpdate(adapterId, port)
      .then(applyProviderCliStatus)
      .catch(() => setActionError('Could not check for updates. Try again.'))
      .finally(() => setChecking(false));
  }, [adapterId, port]);

  const handleUpdate = useCallback(() => {
    setActionError(null);
    updateProviderCli(adapterId, port)
      .then(applyProviderCliUpdateStarted)
      .catch((err: unknown) => {
        console.warn('[settings/ProviderCliVersion] update failed to start', err);
        setActionError(err instanceof Error ? err.message : 'Could not start the update');
      });
  }, [adapterId, port]);

  return { status, checking, actionError, handleCheck, handleUpdate };
}
export function ProviderCliVersion({ port, adapterId, edit, header }: ProviderCliVersionProps) {
  const { status, checking, actionError, handleCheck, handleUpdate } = useUpdate(port, adapterId);
  const menu = (
    <RowMenu label="Program options" testId={'settings-' + adapterId + '-program'}>
      {edit && (
        <DropdownMenuItem data-testid={'settings-' + adapterId + '-change-program'} onSelect={edit}>
          Change program…
        </DropdownMenuItem>
      )}
      {status && (
        <DropdownMenuItem
          disabled={checking || status.update?.state === 'running'}
          data-testid={'settings-' + adapterId + '-cli-check-button'}
          onSelect={handleCheck}
        >
          Check for updates
        </DropdownMenuItem>
      )}
    </RowMenu>
  );
  if (!status && !header) return null;
  const version = status && <VersionDetails status={status} adapterId={adapterId} />;
  return (
    <div data-testid={status && `settings-${adapterId}-cli-version`} className="group/row flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {header ? header(version) : version}
        {checking && <span role="status">Checking…</span>}
        {status && <UpdateAction adapterId={adapterId} status={status} handleUpdate={handleUpdate} />}
        {menu}
      </div>
      {status && <UpdateDetails status={status} adapterId={adapterId} actionError={actionError} />}
    </div>
  );
}

function UpdateDetails({ status, adapterId, actionError }: VersionProps & { actionError: string | null }) {
  return (
    <>
      {status.updateAvailable && !status.canUpdate && (
        <ProviderCliManualCommand
          adapterId={adapterId}
          lead="Mainframe can't tell how this CLI was installed. Run this in a terminal:"
          command={status.updateCommand}
        />
      )}

      {actionError && <p className="text-xs text-fail">{actionError}</p>}

      <UpdateResult status={status} adapterId={adapterId} />
    </>
  );
}

type VersionProps = { status: ProviderCliStatus; adapterId: string };
function UpdateResult({ status, adapterId }: VersionProps) {
  const [showOutput, setShowOutput] = useState(false);
  const running = status.update?.state === 'running';
  const succeeded = status.update?.state === 'succeeded';
  const failed = status.update?.state === 'failed';
  return (
    <>
      {running && status.update && <ProviderCliOutput adapterId={adapterId} output={status.update.output} />}
      {succeeded && status.update && (
        <div data-testid={`settings-${adapterId}-cli-update-result`} className="flex flex-col gap-1">
          <p className="text-xs text-success">Updated to {status.update.versionAfter ?? status.latestVersion}</p>
          <p className="text-xs text-muted-foreground">
            Running sessions keep the previous version until they restart. The model list has been refreshed.
          </p>
          {status.update.output && (
            <button
              type="button"
              data-testid={'settings-' + adapterId + '-show-output'}
              onClick={() => setShowOutput((v) => !v)}
              className="self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              {showOutput ? 'Hide output' : 'Show output'}
            </button>
          )}
          {showOutput && <ProviderCliOutput adapterId={adapterId} output={status.update.output} />}
        </div>
      )}
      {failed && status.update && (
        <div data-testid={`settings-${adapterId}-cli-update-result`} className="flex flex-col gap-2">
          <p className="text-xs text-fail">{status.update.error ?? 'The update failed.'}</p>
          <ProviderCliOutput adapterId={adapterId} output={status.update.output} />
          {status.update.permissionDenied && (
            <ProviderCliManualCommand
              adapterId={adapterId}
              lead="The install looks owned by another user or needs administrator rights. Run this in a terminal instead:"
              command={status.updateCommand}
            />
          )}
        </div>
      )}
    </>
  );
}

function VersionDetails({ status, adapterId }: VersionProps) {
  return (
    <span className="text-meta text-muted-foreground">
      <span data-testid={`settings-${adapterId}-cli-installed`}>Installed {status.installedVersion ?? '—'}</span>
      {' · '}
      {INSTALL_METHOD_LABEL[status.installMethod]}
      {' · '}
      <span data-testid={`settings-${adapterId}-cli-latest`}>
        {status.updateAvailable && status.latestVersion
          ? `Latest ${status.latestVersion}`
          : status.checkFailed
            ? 'Couldn’t check for updates'
            : status.latestVersion
              ? 'Up to date'
              : 'Latest unknown'}
      </span>
    </span>
  );
}

function UpdateAction({ status, adapterId, handleUpdate }: VersionProps & { handleUpdate: () => void }) {
  const running = status.update?.state === 'running';
  return (
    <>
      {status.updateAvailable && status.canUpdate && (
        <Button data-testid={`settings-${adapterId}-cli-update-button`} onClick={handleUpdate} disabled={running}>
          {running ? (
            <span className="flex items-center gap-1.5">
              <RotateCw className="animate-spin" size={14} />
              Updating…
            </span>
          ) : (
            `Update to ${status.latestVersion}`
          )}
        </Button>
      )}
    </>
  );
}
