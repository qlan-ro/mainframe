import { useHost } from '@/lib/host';
import { loadOnOpen } from '@/lib/load-on-open';
import { AddRemoteDialog } from '../daemon/AddRemoteDialog';
import { useOwnedProjects } from './owned-projects';
import { useUnfinishedSetups } from './setups';
import { useOpenTrial } from './try-worker';
import { closeWorkerSetup, useSetupView } from './view';

/** Not preloaded: it brings the terminal along, and few people open it more than once. */
export const SetupWizard = loadOnOpen(() => import('./SetupWizard').then((m) => m.SetupWizard), closeWorkerSetup);

/** The Add worker wizard, opened from anywhere with `openWorkerSetup()`. Mount it once in the shell. */
export function WorkerSetupHost() {
  const view = useSetupView((s) => s.view);
  const host = useHost();
  const owned = useOwnedProjects();
  const unfinished = useUnfinishedSetups();
  useOpenTrial();
  // Without SSH, a personal worker is always paired by its address, so there is nothing to ask.
  const nothingToAsk =
    view?.kind === 'wizard' && !view.setupId && !host.personalWorkers && !owned && !unfinished.length;
  const pairing = view?.kind === 'pair-by-url' || nothingToAsk;
  return (
    <>
      {view?.kind === 'wizard' && !pairing && <SetupWizard {...view} />}
      {pairing && <AddRemoteDialog open mode="add" onClose={closeWorkerSetup} onDone={() => undefined} />}
    </>
  );
}
