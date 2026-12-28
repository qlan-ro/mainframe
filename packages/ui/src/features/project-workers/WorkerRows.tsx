import { askBeside } from '@/features/settings/panes/shared/ask-beside';
import { useState } from 'react';
import { ActivityIcon, DownloadIcon, UnplugIcon, UsersIcon, XIcon } from 'lucide-react';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { RowMenu, SettingRow } from '../settings/panes/shared/SettingRow';
import { resumeSetup, useSetupRun } from '../worker-setup/run-setup';
import { discardSetup, nextStep, setupName, type WorkerSetup } from '../worker-setup/setups';
import { stepLabel } from '../worker-setup/step-text';
import { useWorkerCheck, type WorkerCheck } from './use-worker-check';
import { useOutdatedInstall } from './worker-update';
import { UpdateDialog } from './WorkerUpdate';

const STATUS: Record<WorkerCheck['state'], string> = {
  none: '',
  checking: 'Checking…',
  connected: 'Connected',
  failed: 'Not connected',
};

const OWNER_UNREACHABLE = 'Your workspace there doesn’t answer. Check that the server is running, then check again.';
const MEMBER_UNREACHABLE =
  'Your workspace there doesn’t answer yet. Ask the project’s owner whether it has been started on the server.';

const quiet = 'shrink-0 text-xs text-muted-foreground';

interface RowProps {
  api: CloudWorkersApi;
  worker: CloudWorker;
  who: string;
  /** Absent for a member, who can only check. */
  manage?: { access: () => void; remove: (event: Event) => void };
}

type MenuProps = Pick<RowProps, 'worker' | 'manage'> & {
  busy: boolean;
  check: () => void;
  /** On the Mac that installed the worker, while its release is older than this app. */
  update?: (event: Event) => void;
};

function WorkerMenu({ worker, manage, busy, check, update }: MenuProps) {
  return (
    <RowMenu label={`Manage ${worker.name}`} testId={`project-workers-menu-${worker.id}`}>
      {manage && (
        <DropdownMenuItem data-testid={`project-workers-access-${worker.id}`} onSelect={manage.access}>
          <UsersIcon />
          Access…
        </DropdownMenuItem>
      )}
      {worker.workspaceId && (
        <DropdownMenuItem
          data-testid={`project-workers-check-${worker.id}`}
          disabledReason={busy ? 'Mainframe is checking it now' : undefined}
          onSelect={check}
        >
          <ActivityIcon />
          Check connection
        </DropdownMenuItem>
      )}
      {update && (
        <DropdownMenuItem data-testid={`project-workers-update-${worker.id}`} onSelect={update}>
          <DownloadIcon />
          Update worker…
        </DropdownMenuItem>
      )}
      {manage && (
        <DropdownMenuItem
          variant="destructive"
          data-testid={`project-workers-retire-${worker.id}`}
          onSelect={manage.remove}
        >
          <UnplugIcon />
          Remove from project…
        </DropdownMenuItem>
      )}
    </RowMenu>
  );
}

export function WorkerRow({ api, worker, who, manage }: RowProps) {
  const { result, check } = useWorkerCheck(api, worker, manage ? OWNER_UNREACHABLE : MEMBER_UNREACHABLE);
  const { state, detail, problem } = result;
  const { installId, updated } = useOutdatedInstall(worker);
  const [updating, setUpdating] = useState<HTMLElement>();
  const update = installId ? (event: Event) => setUpdating(askBeside(event)) : undefined;
  return (
    <SettingRow
      label={worker.name}
      testId={`project-workers-row-${worker.id}`}
      description={
        <>
          {who}
          <span role="status" className={cn('mt-0.5 block empty:hidden', problem && 'text-fail')}>
            {problem ?? detail}
          </span>
        </>
      }
    >
      <span className={quiet}>{STATUS[state]}</span>
      {(manage || worker.workspaceId || update) && (
        <WorkerMenu worker={worker} manage={manage} busy={state === 'checking'} check={check} update={update} />
      )}
      {updating && installId && (
        <UpdateDialog
          worker={worker}
          anchor={updating}
          installId={installId}
          close={() => setUpdating(undefined)}
          updated={updated}
        />
      )}
    </SettingRow>
  );
}

/** A worker whose setup was closed before it finished, whether or not Cloud knows it yet. */
export function UnfinishedRow({ setup, remove }: { setup: WorkerSetup; remove?: (event: Event) => void }) {
  const running = useSetupRun(setup.id)?.state === 'running';
  const step = nextStep(setup);
  const name = setupName(setup);
  return (
    <SettingRow
      label={name}
      testId={`worker-setup-unfinished-${setup.id}`}
      description={step && `${running ? 'Working on' : 'Setup isn’t finished. Next'}: ${stepLabel(step, setup)}`}
    >
      <Button
        type="button"
        variant="outline"
        aria-label={`Resume setup of ${name}`}
        onClick={() => resumeSetup(setup.id)}
        data-testid={`worker-setup-resume-${setup.id}`}
      >
        Resume
      </Button>
      <RowMenu label={`Manage ${name}`} testId={`worker-setup-menu-${setup.id}`}>
        <DropdownMenuItem
          disabledReason={running ? 'Wait for the current step to finish' : undefined}
          data-testid={`worker-setup-discard-${setup.id}`}
          onSelect={() => discardSetup(setup)}
        >
          <XIcon />
          Discard setup
        </DropdownMenuItem>
        {remove && (
          <DropdownMenuItem
            variant="destructive"
            disabledReason={running ? 'Wait for the current step to finish' : undefined}
            data-testid={`worker-setup-remove-${setup.id}`}
            onSelect={remove}
          >
            <UnplugIcon />
            Remove from project…
          </DropdownMenuItem>
        )}
      </RowMenu>
    </SettingRow>
  );
}
