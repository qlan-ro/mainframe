export function artifactLink(projectId: string, artifactId: string, version?: number) {
  const path = `mainframe://projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`;
  return version === undefined ? path : `${path}?version=${version}`;
}
