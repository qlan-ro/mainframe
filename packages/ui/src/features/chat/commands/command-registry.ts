/**
 * The slash commands the daemon offers, published once they load and read back
 * imperatively when a message is sent.
 *
 * A module-level store rather than context because the reader is
 * `AcpChatController`, which is not a React component and cannot take one —
 * the same shape `session-reference-store` uses for the `@` references folded
 * in at submit.
 */
import type { CustomCommand } from '@qlan-ro/mainframe-types';
import { matchSlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';

let published: readonly CustomCommand[] = [];

export function publishCommands(commands: readonly CustomCommand[]): void {
  published = commands;
}

/** The daemon command a draft names. */
export interface CommandInvocation {
  name: string;
  source: string;
}

/**
 * The daemon command a draft runs, or null when it is an ordinary prompt: the
 * name must open the text and end at whitespace or the end, so
 * `/launch-config for the api` runs it with that input and `/launch-configx`
 * does not. The draft is still sent as typed, since the daemon reads the
 * command from the prompt's text; the send path only needs to know that a
 * command bypasses the queue and is never steered.
 */
export function matchCommandInvocation(
  text: string,
  available: readonly CustomCommand[] = published,
): CommandInvocation | null {
  const match = matchSlashCommand(text, available);
  const command = match && available.find((c) => c.name === match.name);
  return command ? { name: command.name, source: command.source } : null;
}
