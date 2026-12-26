/**
 * A `/` picker's entries for a session that is set up: the list its ACP replies and updates carry,
 * which already resolves name conflicts and scopes skills to the session's directory. A skill the
 * project's skills list also has keeps that richer record.
 */
import type { CustomCommand, Skill } from '@qlan-ro/mainframe-types';
import type { SlashCommand } from './session-commands';

export interface SlashList {
  commands: CustomCommand[];
  skills: Skill[];
}

const SCOPES: readonly string[] = ['project', 'global', 'plugin'] satisfies Skill['scope'][];

export function slashListFromSession(listed: readonly SlashCommand[], known: readonly Skill[]): SlashList {
  const commands: CustomCommand[] = [];
  const skills: Skill[] = [];
  for (const command of listed) {
    if (command.origin?.source === 'skill') skills.push(knownSkill(command, known) ?? listedSkill(command));
    else
      commands.push({
        name: command.name,
        description: command.description,
        source: sourceOf(command),
        ...hintOf(command),
      });
  }
  return { commands, skills };
}

/** The reported hint only: `command.hint` also carries the daemon's stand-in for a skill that has none. */
function hintOf({ origin }: SlashCommand): { argumentHint?: string } {
  return origin?.argumentHint ? { argumentHint: origin.argumentHint } : {};
}

function sourceOf(command: SlashCommand): string {
  if (command.origin?.source === 'provider') return command.origin.adapterId ?? 'provider';
  return 'mainframe';
}

function knownSkill(command: SlashCommand, known: readonly Skill[]): Skill | undefined {
  return known.find((skill) => (skill.invocationName ?? skill.name) === command.name);
}

function listedSkill(command: SlashCommand): Skill {
  const origin = command.origin;
  const scope = origin?.scope && SCOPES.includes(origin.scope) ? (origin.scope as Skill['scope']) : 'project';
  return {
    id: `session:${command.name}`,
    adapterId: origin?.adapterId ?? '',
    name: command.name,
    displayName: origin?.displayName ?? command.name,
    description: command.description,
    scope,
    filePath: '',
    content: '',
    invocationName: command.name,
    ...hintOf(command),
  };
}
