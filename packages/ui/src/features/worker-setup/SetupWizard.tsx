import { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { AccessPage } from './AccessPage';
import { draftFrom, newDraft, ownedChoice, startSetup, type SetupDraft } from './draft';
import { useOwnedProjects } from './owned-projects';
import { ProvidersPage } from './ProvidersPage';
import { ReadyPage } from './ReadyPage';
import { resumeSetup, unfinishedToast, useSetupRun } from './run-setup';
import { ServerPage } from './ServerPage';
import { SetupPage } from './SetupPage';
import { findSetup, setupName, useUnfinishedSetups, type WorkerSetup } from './setups';
import { closeWorkerSetup, openWorkerSetup, showPairByUrl, type SetupView } from './view';

type Page = 'access' | 'server' | 'providers';

function useQuestions(projectId?: string, previous?: WorkerSetup) {
  const ssh = !!useHost().personalWorkers;
  const owned = useOwnedProjects();
  const unfinished = useUnfinishedSetups();
  const asks = !!owned || unfinished.length > 0;
  const [page, setPage] = useState<Page>(() => (projectId || previous || !asks ? 'server' : 'access'));
  const [lost, setLost] = useState(false);
  const [draft, setDraft] = useState<SetupDraft>(() => {
    if (previous) return draftFrom(previous);
    const membershipId = owned?.projects.find((p) => p.id === projectId)?.membershipId ?? '';
    const access = projectId ? 'project' : asks ? undefined : 'personal';
    return newDraft({ access, membershipId, via: ssh ? 'ssh' : 'prepared' });
  });
  const edit = (change: Partial<SetupDraft>) => {
    setLost(false);
    setDraft((d) => ({ ...d, ...change }));
  };
  if (page !== 'access' && draft.access === 'project' && !ownedChoice(draft, owned)) {
    setPage('access');
    setLost(true);
    setDraft((d) => ({ ...d, access: undefined, membershipId: '' }));
  }
  return { ssh, owned, asks, page, setPage, lost, draft, edit };
}

function Questions({ projectId, previous }: { projectId?: string; previous?: WorkerSetup }) {
  const { ssh, owned, asks, page, setPage, lost, draft, edit } = useQuestions(projectId, previous);
  const start = () => startSetup(draft, owned, previous);
  if (page === 'access') {
    const next = () => (draft.access === 'personal' && !ssh ? showPairByUrl() : setPage('server'));
    return <AccessPage draft={draft} edit={edit} owned={owned} lost={lost} next={next} />;
  }
  if (page === 'providers')
    return <ProvidersPage draft={draft} edit={edit} back={() => setPage('server')} next={start} />;
  return (
    <ServerPage
      draft={draft}
      edit={edit}
      ssh={ssh}
      projectName={ownedChoice(draft, owned)?.name}
      back={asks ? () => setPage('access') : undefined}
      next={() => (draft.access === 'project' && draft.via === 'prepared' ? start() : setPage('providers'))}
    />
  );
}

function close(setupId?: string) {
  closeWorkerSetup();
  const setup = setupId && findSetup(setupId);
  if (!setup) return;
  mfToast.info(setupName(setup) + ' isn’t finished', {
    id: unfinishedToast(setup.id),
    description: setup.project
      ? 'Resume it from the Workers tab in project settings.'
      : 'You can finish it later from Add worker.',
    action: { label: 'Resume', onClick: () => resumeSetup(setup.id) },
  });
}

function Pages({ setupId, projectId }: Extract<SetupView, { kind: 'wizard' }>) {
  const run = useSetupRun(setupId ?? '');
  const unfinished = useUnfinishedSetups().find((s) => s.id === setupId);
  const [previous, setPrevious] = useState<WorkerSetup>();
  if (run?.state === 'finished') return <ReadyPage setup={run.setup} close={closeWorkerSetup} />;
  if (!unfinished) return <Questions key={previous?.id} projectId={projectId} previous={previous} />;
  function edit() {
    setPrevious(unfinished);
    openWorkerSetup();
  }
  return <SetupPage setup={unfinished} run={run} close={() => close(setupId)} edit={edit} />;
}

export function SetupWizard(view: Extract<SetupView, { kind: 'wizard' }>) {
  return (
    <Dialog open onOpenChange={(open) => !open && close(view.setupId)}>
      <DialogContent
        data-testid="worker-setup-dialog"
        className="max-h-[calc(100%-2rem)] overflow-auto sm:max-w-lg"
        // A stray click must not drop answers or a sign-in terminal.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <Pages {...view} />
      </DialogContent>
    </Dialog>
  );
}
