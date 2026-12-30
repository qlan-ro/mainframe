import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useState } from 'react';
import { Cloud } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { TeamSettings } from '../cloud-team/TeamSettings';
import { useWaitingDevices } from '../device-trust';
import { TabAction } from '../projects/settings/tab-action';
import { knownAs, useCopies } from '../projects/shared-copy';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { cloudConfigured } from './account';
import { CloudSignIn } from './CloudAccess';
import type { Ended } from './known';
import { SavedNotice } from './SavedNotice';
import { useCloudView } from './view';
import { endedBy, refreshCloud } from './workspace';

function SyncStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <StateRow
      state="failed"
      message="Couldn’t load shared work"
      reason="Mainframe Cloud didn’t answer"
      onRetry={refreshCloud}
      testId="retry-cloud-sync"
    />
  ) : (
    <StateRow state="loading" message="Loading shared work…" onRetry={refreshCloud} testId="cloud-sync-loading-retry" />
  );
}

function SignInFirst() {
  const [login, setLogin] = useState(false);
  const close = useCallback(() => setLogin(false), []);
  return (
    <>
      <TabAction>
        <Button size="sm" data-testid="project-sign-in" onClick={() => setLogin(true)}>
          <Cloud />
          Sign in…
        </Button>
      </TabAction>
      <p className="text-xs text-muted-foreground">
        Sign in to Mainframe Cloud to see who is in this project. Your local projects keep working either way.
      </p>
      {login && <CloudSignIn close={close} />}
    </>
  );
}

/** The Members tab of a project that was shared once, in every state of the Cloud connection. */
export function People({ local }: { local: Pick<Project, 'id'> }) {
  const view = useCloudView();
  const port = useKnownDaemonPort();
  const account = view.state === 'live' ? view.account : null;
  const copies = useCopies(local.id);
  const project = 'known' in view ? knownAs(view.known, copies) : null;
  const devices = useWaitingDevices(port, account ? project?.id : undefined);
  if (view.state === 'signed-out') return cloudConfigured() ? <SignInFirst /> : null;
  if (view.state === 'loading' || view.state === 'failed') return <SyncStatus failed={view.state === 'failed'} />;
  const { known } = view;
  if (!project) return <AccessEnded how={endedBy(known, local.id)} />;
  const saved = known.members[project.membershipId];
  return (
    <div className="grid grid-cols-1 gap-3">
      {view.state === 'saved' && <SavedNotice reason={view.reason} savedAt={saved?.savedAt ?? known.savedAt} />}
      <TeamSettings
        key={known.profile.id}
        api={account?.api ?? null}
        saved={saved}
        project={project}
        devices={devices}
        onChanged={() => void refreshCloud()}
      />
    </div>
  );
}

const COME_BACK = 'To come back, ask the owner for a new invitation link.';
const ENDED: Record<Ended | 'lost', { title: string; next: string }> = {
  lost: { title: 'You no longer have access to the shared project', next: COME_BACK },
  left: { title: 'You left the shared project', next: COME_BACK },
  deleted: {
    title: 'You deleted the shared project',
    next: 'This project can’t be shared again. To share the work, create a new project. It can use the same folders.',
  },
};

function AccessEnded({ how = 'lost' }: { how?: Ended | 'lost' }) {
  return (
    <div role="status" className="grid gap-1 py-2 text-sm" data-testid="cloud-access-ended">
      <p className="font-medium">{ENDED[how].title}</p>
      <p className="text-muted-foreground">
        Its tasks, artifacts and shared sessions are gone from this app. Your forks move to No project, and your private
        sessions and local files are still here. {ENDED[how].next}
      </p>
    </div>
  );
}
