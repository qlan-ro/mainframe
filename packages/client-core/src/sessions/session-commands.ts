/**
 * The slash commands of each session on one facade connection, as ACP sends them: complete in every
 * `session/new` and `session/resume` reply, then replaced in full by each `available_commands_update`.
 * A client runs one by sending the prompt text as typed: `/name`, then whitespace and any input.
 */
import {
  AvailableCommandSchema,
  CommandOriginSchema,
  MAINFRAME_META_NAMESPACE,
  lenientArray,
  type AvailableCommand,
  type CommandOrigin,
  type SessionUpdate,
} from '@qlan-ro/mainframe-types';

export interface SlashCommand {
  name: string;
  description: string;
  hint?: string;
  /** Absent when the server says nothing about where the command comes from. */
  origin?: CommandOrigin;
}

type UpdateSource = (listener: (sessionId: string, update: SessionUpdate) => void) => () => void;

const CommandListSchema = lenientArray(AvailableCommandSchema);

export function readSlashCommands(raw: unknown): SlashCommand[] {
  const parsed = CommandListSchema.safeParse(raw ?? []);
  return parsed.success ? parsed.data.map(toSlashCommand) : [];
}

function toSlashCommand(command: AvailableCommand): SlashCommand {
  const origin = CommandOriginSchema.safeParse(command._meta?.[MAINFRAME_META_NAMESPACE]);
  return {
    name: command.name,
    description: command.description,
    ...(command.input ? { hint: command.input.hint } : {}),
    ...(origin.success ? { origin: origin.data } : {}),
  };
}

/** The listed command a prompt's text runs: `/name` followed by whitespace or the end. */
export function matchSlashCommand(
  text: string,
  commands: readonly Pick<SlashCommand, 'name'>[],
): { name: string; input?: string } | null {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match || !commands.some((command) => command.name === match[1])) return null;
  const input = match[2]?.trim();
  return { name: match[1]!, ...(input ? { input } : {}) };
}

export class SessionCommandStore {
  private readonly lists = new Map<string, SlashCommand[]>();
  private readonly listeners = new Set<() => void>();

  constructor(updates: UpdateSource) {
    updates((sessionId, update) => {
      if (update.sessionUpdate === 'available_commands_update') this.replace(sessionId, update.availableCommands);
    });
  }

  /** `raw` is the session's complete list, as a setup reply or an update carries it. */
  replace(sessionId: string, raw: unknown): void {
    this.lists.set(sessionId, readSlashCommands(raw));
    for (const listener of this.listeners) listener();
  }

  /** Undefined until the session has been set up on this connection. */
  get(sessionId: string): readonly SlashCommand[] | undefined {
    return this.lists.get(sessionId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
