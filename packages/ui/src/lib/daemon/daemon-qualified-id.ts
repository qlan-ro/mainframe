export function daemonQualifiedId(daemonId: string, rawId: string | null): string {
  return JSON.stringify([daemonId, rawId]);
}
