import { mfToast } from '@/lib/toast';

export function artifactLink(projectId: string, artifactId: string, version?: number) {
  const path = `mainframe://projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`;
  return version === undefined ? path : `${path}?version=${version}`;
}

export type ArtifactTarget = { projectId: string; artifactId: string; version?: number };

export function parseArtifactLink(href: string): ArtifactTarget | undefined {
  const match = /^mainframe:\/\/projects\/([\w-]{1,256})\/artifacts\/([\w-]{1,256})(?:\?version=([1-9]\d*))?$/.exec(
    href,
  );
  if (!match) return;
  const [, projectId, artifactId, raw] = match;
  if (!projectId || !artifactId) return;
  if (!raw) return { projectId, artifactId };
  const version = Number(raw);
  if (Number.isSafeInteger(version)) return { projectId, artifactId, version };
}

export const OPEN_ARTIFACT = 'mainframe:open-shared-artifact';

export async function copyArtifactLink(artifact: { projectId: string; id: string }, version?: number) {
  try {
    await navigator.clipboard.writeText(artifactLink(artifact.projectId, artifact.id, version));
    mfToast.success(version === undefined ? 'Link copied' : `Link to v${version} copied`);
  } catch {
    mfToast.error('Couldn’t copy the link');
  }
}
