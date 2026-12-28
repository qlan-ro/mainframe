import { useHost } from '@/lib/host';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { useOwnedProjects } from './owned-projects';

import { useOpenTrial } from './try-worker';
import { closeWorkerSetup, useSetupView } from './view';

export const AddRemoteDialog = loadOnOpen(
  () => import('../daemon/AddRemoteDialog').then((m) => m.AddRemoteDialog),
  ({ onClose }) => onClose(),
);

/** Not preloaded: it brings the terminal along, and few people open it more than once. */
export const SetupWizard = loadOnOpen(() => import('./SetupWizard').then((m) => m.SetupWizard), closeWorkerSetup);

/** The Add worker wizard, opened from anywhere with `openWorkerSetup()`. Mount it once in the shell. */
export function WorkerSetupHost() {
  const view = useSetupView((s) => s.view);
  const host = useHost();
  const owned = useOwnedProjects();

  usePreload(AddRemoteDialog);
  useOpenTrial();
  // Without SSH, a personal worker is always paired by its address, so there is nothing to ask.
  const nothingToAsk = !view?.setupId && !host.personalWorkers && !owned;
  if (!view) return null;
  return nothingToAsk ? <AddRemoteDialog mode="add" onClose={closeWorkerSetup} /> : <SetupWizard {...view} />;
}
