import { useEffect } from 'react';
import { mfToast } from '@/lib/toast';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { OPEN_ARTIFACT, parseArtifactLink } from '../published-artifacts/artifact-link';
import { boundProject, useSharedWork } from './workspace';

export function SharedArtifactHost() {
  const work = useSharedWork();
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
        mfToast.error(`Open ${project.name} from Home on this worker first.`);
        return;
      }
      emitSurfaceIntent({
        type: 'open-artifact-tab',
        title: 'Artifact',
        target: {
          projectId: localId,
          artifactId: parsed.artifactId,
          version: parsed.version,
          membershipId: project.membershipId,
          cloudProjectId: project.id,
        },
      });
    }
    window.addEventListener(OPEN_ARTIFACT, open);
    return () => window.removeEventListener(OPEN_ARTIFACT, open);
  }, [work]);
  return null;
}
