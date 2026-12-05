export interface SendCommandMetadata {
  command?: { name: string; source: string; args?: string };
}

type ResolveCommand = (name: string) => { name: string; source: string } | null;

/**
 * Turns a leading `/slash` into the command metadata the daemon expects. Unknown
 * slashes stay plain text so the agent still receives what the user typed.
 */
export function parseCommandMetadata(text: string, resolveCommand: ResolveCommand): SendCommandMetadata | undefined {
  const match = text.match(/^\/(\S+)/);
  if (!match) return undefined;
  const resolved = resolveCommand(match[1]!);
  if (!resolved) return undefined;
  return {
    command: {
      name: resolved.name,
      source: resolved.source,
      args: text.slice(match[0]!.length).trim() || undefined,
    },
  };
}
