/** A link to an artifact published in a shared project. Only a signed-in member can open it. */
export type ArtifactTarget = { projectId: string; artifactId: string; version?: number };

export function artifactLink(projectId: string, artifactId: string, version?: number) {
  const path = `mainframe://projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`;
  return version === undefined ? path : `${path}?version=${version}`;
}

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
