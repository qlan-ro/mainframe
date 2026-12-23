import { useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { createRequestId } from '../cloud-team/cloud-errors';
import { SettingGroup } from '../settings/panes/shared/SettingGroup';
import type { WorkerSetup } from '../worker-setup/setups';
import { AccessDialog } from './AccessDialog';
import { audience } from './audience';
import { WorkerChangeDialog } from './WorkerChangeDialog';
import { UnfinishedRow, WorkerRow } from './WorkerRows';
import type { WorkerChange, WorkerRoster, WorkerView } from './worker-state';

interface WorkerListProps {
  api: CloudWorkersApi;
  view: WorkerRoster;
  owner: boolean;
  membershipId: string;
  /** The owner's setups for this project that were closed before they finished. */
  setups: readonly WorkerSetup[];
  onUpdate: (view: WorkerView) => void;
}

function change(worker: CloudWorker, kind: 'grant' | 'revoke', member: CloudMember): WorkerChange {
  return { worker, requestId: createRequestId(), kind, member };
}

function withSaved(view: WorkerRoster, saved: CloudWorker): WorkerRoster {
  const workers = view.workers.map((worker) => (worker.id === saved.id ? saved : worker));
  return { ...view, workers: workers.filter((worker) => !worker.retiredAt) };
}

const unlisted = (setups: readonly WorkerSetup[], workers: CloudWorker[]) =>
  setups.filter((setup) => !workers.some((worker) => worker.id === setup.cloudWorker?.id));

/** One row per worker, in the row style of the Members tab. A setup that isn't finished shares its worker's row. */
export function WorkerList({ api, view, owner, membershipId, setups, onUpdate }: WorkerListProps) {
  const { workers, members } = view;
  const [accessId, showAccess] = useState<string>();
  const [asked, ask] = useState<WorkerChange>();
  const open = workers.find((worker) => worker.id === accessId);
  const manages = (worker: CloudWorker) => owner && worker.grantedMembershipIds !== undefined;
  const remove = (worker: CloudWorker) => () => ask({ worker, requestId: createRequestId(), kind: 'retire' });
  return (
    <SettingGroup title="Project workers">
      {workers.map((worker) => {
        const setup = setups.find((s) => s.cloudWorker?.id === worker.id);
        if (setup)
          return <UnfinishedRow key={worker.id} setup={setup} remove={manages(worker) ? remove(worker) : undefined} />;
        return (
          <WorkerRow
            key={worker.id}
            api={api}
            worker={worker}
            who={audience(worker, members, membershipId)}
            manage={manages(worker) ? { access: () => showAccess(worker.id), remove: remove(worker) } : undefined}
          />
        );
      })}
      {unlisted(setups, workers).map((setup) => (
        <UnfinishedRow key={setup.id} setup={setup} />
      ))}
      {open && (
        <AccessDialog
          worker={open}
          members={members}
          membershipId={membershipId}
          ask={(kind, member) => ask(change(open, kind, member))}
          close={() => showAccess(undefined)}
        />
      )}
      {asked && (
        <WorkerChangeDialog
          api={api}
          change={asked}
          onClose={() => ask(undefined)}
          onInvalidated={onUpdate}
          onSaved={(saved) => {
            onUpdate(withSaved(view, saved));
            ask(undefined);
          }}
        />
      )}
    </SettingGroup>
  );
}
