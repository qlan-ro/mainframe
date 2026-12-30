import { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { draftFrom, newDraft, ownedChoice, startSetup, type SetupDraft } from './draft';
import { useOwnedProjects } from './owned-projects';
import { ReadyPage } from './ReadyPage';
import { resumeSetup, setupRunning, useSetupRun } from './run-setup';
import { ServerPage } from './ServerPage';
import { SetupPage } from './SetupPage';
import { findSetup, setupName, useUnfinishedSetups, type WorkerSetup } from './setups';
import { closeWorkerSetup, openWorkerSetup, setupToast, showSetup, type SetupView } from './view';

function useDraft(projectId?: string, previous?: WorkerSetup) {
  const ssh = !!useHost().personalWorkers;
  const owned = useOwnedProjects();
  const [lost, setLost] = useState(false);
  const [draft, setDraft] = useState<SetupDraft>(() => {
    if (previous) return draftFrom(previous);
    const membershipId = owned?.projects.find((p) => p.id === projectId)?.membershipId ?? '';
    return newDraft({ access: projectId ? 'project' : 'personal', membershipId, via: ssh ? 'ssh' : 'prepared' });
  });
  const edit = (change: Partial<SetupDraft>) => {
    setLost(false);
    setDraft((d) => ({ ...d, ...change }));
  };
  if (draft.access === 'project' && !ownedChoice(draft, owned)) {
    setLost(true);
    setDraft((d) => ({ ...d, access: undefined, membershipId: '' }));
  }
  return { ssh, owned, lost, draft, edit };
}

function Questions({ projectId, previous }: { projectId?: string; previous?: WorkerSetup }) {
  const questions = useDraft(projectId, previous);
  return <ServerPage {...questions} next={() => startSetup(questions.draft, questions.owned, previous)} />;
}

function close(setupId?: string) {
  closeWorkerSetup();
  const setup = setupId && findSetup(setupId);
  if (!setup) return;
  const place = setup.project ? 'the Workers tab in project settings' : 'Account and workers';
  if (setupRunning(setup.id)) {
    mfToast.info(setupName(setup) + ' is still being set up', {
      id: setupToast(setup.id),
      description: `Setup goes on in ${place}.`,
      action: { label: 'Show', onClick: () => showSetup(setup.id) },
    });
    return;
  }
  mfToast.info(setupName(setup) + ' isn’t finished', {
    id: setupToast(setup.id),
    description: `Resume it from ${place}.`,
    action: { label: 'Resume', onClick: () => resumeSetup(setup.id) },
  });
}

function Pages({ setupId, projectId }: SetupView) {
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

export function SetupWizard(view: SetupView) {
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
