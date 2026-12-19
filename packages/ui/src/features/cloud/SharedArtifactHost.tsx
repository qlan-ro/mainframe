import { useEffect, useState } from 'react';
import { mfToast } from '@/lib/toast';
import { ArtifactLibraryDialog } from '../artifact-library/ArtifactLibraryDialog';
import { OPEN_ARTIFACT, parseArtifactLink, type ArtifactTarget } from '../published-artifacts/artifact-link';
import { boundProject, useSharedWork } from './workspace';

type Target = ArtifactTarget & { localId: string; membershipId: string };

export function SharedArtifactHost() {
  const work = useSharedWork();
  const [target, setTarget] = useState<Target>();
  useEffect(() => {
    function open(event: Event) {
      const parsed =
        event instanceof CustomEvent && typeof event.detail === 'string' ? parseArtifactLink(event.detail) : undefined;
      if (!parsed) return;
      const project = work?.snapshot?.projects.find((p) => p.id === parsed.projectId);
      if (!work || !project) {
        mfToast.error(work ? 'This project is unavailable.' : 'Sign in to Mainframe Cloud to open this artifact.');
        return;
      }
      const localId = boundProject(work.account, project);
      if (!localId) {
        mfToast.error('Open the shared project in My Work on this worker first.');
        return;
      }
      setTarget({ ...parsed, localId, membershipId: project.membershipId });
    }
    window.addEventListener(OPEN_ARTIFACT, open);
    return () => window.removeEventListener(OPEN_ARTIFACT, open);
  }, [work]);
  if (
    !target ||
    !work?.snapshot?.projects.some((p) => p.id === target.projectId && p.membershipId === target.membershipId)
  )
    return null;
  return (
    <ArtifactLibraryDialog
      key={JSON.stringify(target)}
      projectId={target.localId}
      initialVersion={target}
      close={() => setTarget(undefined)}
    />
  );
}
