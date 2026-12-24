import { artifactLink } from '@qlan-ro/mainframe-client-core/api/artifact-link';
import { mfToast } from '@/lib/toast';

export { artifactLink, parseArtifactLink, type ArtifactTarget } from '@qlan-ro/mainframe-client-core/api/artifact-link';

export const OPEN_ARTIFACT = 'mainframe:open-shared-artifact';

export async function copyArtifactLink(artifact: { projectId: string; id: string }, version?: number) {
  try {
    await navigator.clipboard.writeText(artifactLink(artifact.projectId, artifact.id, version));
    mfToast.success(version === undefined ? 'Link copied' : `Link to v${version} copied`);
  } catch {
    mfToast.error('Couldn’t copy the link');
  }
}
