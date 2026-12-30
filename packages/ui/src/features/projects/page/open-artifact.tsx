import { useEffect } from 'react';
import { create } from 'zustand';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { mfToast } from '@/lib/toast';
import { useProjectsStore } from '@/store/projects';
import { ArtifactLibraryDialog, type ArtifactLibraryDialogProps } from '../../artifact-library/ArtifactLibraryDialog';
import { openSharedHome } from '../../cloud/shared-home';
import { boundProject, useSharedWork } from '../../cloud/workspace';
import { useSwitchToWorker } from '../../daemon/use-switch-to-worker';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';

type Opened = Omit<ArtifactLibraryDialogProps, 'close' | 'onChanged'>;

/** A place in a library: of a local project, or of a shared one that may not be on this worker yet. */
export type ArtifactTarget = Omit<Opened, 'projectId'> & { projectId?: string; shared?: CloudProject };

/** `pages` counts the pages on screen that show the library themselves. */
const useOpened = create<{ target?: Opened; pages: number }>(() => ({ pages: 0 }));

export function useOpenArtifact() {
  const port = useDaemonPort();
  const switchToWorker = useSwitchToWorker();
  const account = useSharedWork()?.account;
  async function localProject(shared?: CloudProject) {
    if (!account || !shared) return;
    const bound = boundProject(account, shared);
    if (bound && useProjectsStore.getState().projects.some((p) => p.id === bound)) return bound;
    return openSharedHome(account, shared, { port, switchToWorker });
  }
  /** Answers whether it opened. */
  return async ({ shared, ...target }: ArtifactTarget) => {
    try {
      const projectId = target.projectId ?? (await localProject(shared));
      if (projectId) useOpened.setState({ target: { ...target, projectId } });
      return projectId !== undefined;
    } catch (error) {
      if (!account?.signal.aborted)
        mfToast.error('Couldn’t open artifacts', { description: error instanceof Error ? error.message : undefined });
      return false;
    }
  };
}

/** The library `useOpenArtifact` opens, on a page that lists artifacts. One per page. */
export function OpenArtifact({ onChanged }: { onChanged: () => void }) {
  useEffect(() => {
    useOpened.setState(({ pages }) => ({ pages: pages + 1 }));
    return () => useOpened.setState(({ pages }) => ({ pages: pages - 1 }));
  }, []);
  return <OpenedLibrary onChanged={onChanged} />;
}

/** The same library over everything else, for one picked in the search. */
export function OpenArtifactAnywhere() {
  const onPage = useOpened((s) => s.pages > 0);
  return onPage ? null : <OpenedLibrary />;
}

function OpenedLibrary({ onChanged }: { onChanged?: () => void }) {
  const target = useOpened((s) => s.target);
  const close = () => useOpened.setState({ target: undefined });
  useEffect(() => close, []);
  if (!target) return null;
  return <ArtifactLibraryDialog key={JSON.stringify(target)} {...target} close={close} onChanged={onChanged} />;
}
