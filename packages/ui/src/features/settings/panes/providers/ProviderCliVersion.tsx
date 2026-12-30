import { Copy, FolderOpen, RefreshCw } from 'lucide-react';
import { RowMenu } from '../shared/SettingRow';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import type { CliInstallMethod, ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useProviderCliStatus, applyProviderCliStatus, applyProviderCliUpdateStarted } from '@/store/cli-update';
import { checkProviderCliUpdate, updateProviderCli } from '@/lib/api/cli-update';
import { mfToast } from '@/lib/toast';
import { ProviderCliOutput } from './ProviderCliOutput';
import { ProviderCliManualCommand } from './ProviderCliManualCommand';

interface ProviderCliVersionProps {
  header?: (version: ReactNode) => ReactNode;
  /** Stands after the row's buttons. */
  trailing?: ReactNode;
  edit?: () => void;
  /** Runs once the menu that called `edit` is gone, so its field can take the focus. */
  focusEdited?: () => void;
  /** The program that runs. */
  path?: string;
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
      .catch(() => setActionError('Couldn’t check for updates. Try again.'))
      .finally(() => setChecking(false));
  }, [adapterId, port]);

  const handleUpdate = useCallback(() => {
    setActionError(null);
    updateProviderCli(adapterId, port)
      .then(applyProviderCliUpdateStarted)
      .catch((err: unknown) => {
        console.warn('[settings/ProviderCliVersion] update failed to start', err);
        setActionError(err instanceof Error ? err.message : 'Couldn’t start the update');
      });
  }, [adapterId, port]);

  return { status, checking, actionError, handleCheck, handleUpdate };
}

async function copyPath(path: string) {
  try {
    await navigator.clipboard.writeText(path);
    mfToast.success('Path copied');
  } catch {
    mfToast.error('Couldn’t copy the path. Try again.');
  }
}

type MenuProps = Pick<ProviderCliVersionProps, 'adapterId' | 'edit' | 'focusEdited' | 'path'> & {
  /** Absent while nothing is known about its version. */
  check?: () => void;
  busy: boolean;
};

function ProgramMenu({ adapterId, edit, focusEdited, path, check, busy }: MenuProps) {
  const editing = useRef(false);
  return (
    <RowMenu
      label="Program options"
      testId={'settings-' + adapterId + '-program'}
      onCloseAutoFocus={(event) => {
        if (!editing.current) return;
        editing.current = false;
        event.preventDefault();
        focusEdited?.();
      }}
    >
      {check && (
        <DropdownMenuItem
          disabledReason={busy ? 'Mainframe is checking or updating now' : undefined}
          data-testid={'settings-' + adapterId + '-cli-check-button'}
          onSelect={check}
        >
          <RefreshCw /> Check for updates
        </DropdownMenuItem>
      )}
      {edit && (
        <DropdownMenuItem
          data-testid={'settings-' + adapterId + '-change-program'}
          onSelect={() => {
            editing.current = true;
            edit();
          }}
        >
          <FolderOpen /> Use another program…
        </DropdownMenuItem>
      )}
      {path && (
        <DropdownMenuItem data-testid={'settings-' + adapterId + '-copy-path'} onSelect={() => void copyPath(path)}>
          <Copy /> Copy path
        </DropdownMenuItem>
      )}
    </RowMenu>
  );
}

export function ProviderCliVersion({ port, adapterId, header, trailing, ...program }: ProviderCliVersionProps) {
  const { status, checking, actionError, handleCheck, handleUpdate } = useUpdate(port, adapterId);
  if (!status && !header) return null;
  const version = status && <VersionDetails status={status} adapterId={adapterId} />;
  return (
    <div data-testid={status && `settings-${adapterId}-cli-version`} className="group/row flex flex-col gap-2">
      <div className="relative flex flex-wrap items-center gap-2">
        {header ? header(version) : version}
        {checking && <span role="status">Checking…</span>}
        {status && <UpdateAction adapterId={adapterId} status={status} handleUpdate={handleUpdate} />}
        <ProgramMenu
          adapterId={adapterId}
          check={status && handleCheck}
          busy={checking || status?.update?.state === 'running'}
          {...program}
        />
        {trailing}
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
          lead="Mainframe can't tell how this program was installed. Run this in a terminal:"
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

/** Nothing while the update button already names the new version. */
function latestText({ updateAvailable, canUpdate, latestVersion, checkFailed }: ProviderCliStatus) {
  if (updateAvailable && latestVersion) return canUpdate ? undefined : `${latestVersion} is out`;
  if (checkFailed) return 'Couldn’t check for updates';
  return latestVersion ? 'Up to date' : 'Latest unknown';
}

function VersionDetails({ status, adapterId }: VersionProps) {
  const latest = latestText(status);
  return (
    <span className="text-meta">
      <span data-testid={`settings-${adapterId}-cli-installed`}>{status.installedVersion ?? 'Version unknown'}</span>
      {' · '}
      {INSTALL_METHOD_LABEL[status.installMethod]}
      {latest && (
        <>
          {' · '}
          <span data-testid={`settings-${adapterId}-cli-latest`}>{latest}</span>
        </>
      )}
    </span>
  );
}

function UpdateAction({ status, adapterId, handleUpdate }: VersionProps & { handleUpdate: () => void }) {
  const running = status.update?.state === 'running';
  return (
    <>
      {status.updateAvailable && status.canUpdate && (
        <Button
          data-testid={`settings-${adapterId}-cli-update-button`}
          className="relative"
          onClick={handleUpdate}
          busy={running}
        >
          Update to {status.latestVersion}
        </Button>
      )}
    </>
  );
}
