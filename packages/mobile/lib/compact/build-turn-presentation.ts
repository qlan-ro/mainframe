import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { activityMemberIdentity, buildActivityGroups } from './build-activity-groups';
import { resolveToolStatus } from './tool-status';
import { toolKind } from './tool-kind';
import { messageSourceUnits } from './source-units';
import { indexDisplayUnits, indexSourceTurns } from './turn-disclosure-index';
import { verifiedTurnTiming } from './turn-timing';
import type {
  DisplayUnit,
  MessagePresentation,
  SourceUnit,
  TurnDisclosure,
  TurnPresentation,
  TurnScope,
} from './turn-types';

/**
 * Consecutive units of one turn and one kind (work or not) are one chunk. Units with no provider turn
 * never join across messages, so a chat from an older daemon groups within each message only.
 */
function groupUnits(units: readonly SourceUnit[], scope: TurnScope): DisplayUnit[] {
  const chunks: SourceUnit[][] = [];
  for (const unit of units) {
    const last = chunks[chunks.length - 1];
    if (
      last &&
      last[0]!.work === unit.work &&
      last[0]!.turnKey === unit.turnKey &&
      (unit.turnKey || last[0]!.messageId === unit.messageId)
    )
      last.push(unit);
    else chunks.push([unit]);
  }
  return chunks.flatMap((chunk, index) =>
    buildActivityGroups(chunk, scope.pendingToolIds, index === chunks.length - 1, !!scope.isRunning).map((entry) => {
      if (entry.type === 'standalone') return entry.member as SourceUnit;
      const members = entry.members as readonly SourceUnit[];
      return { ...members[0]!, activity: { group: entry, members } };
    }),
  );
}

function turn(
  units: readonly SourceUnit[],
  interrupted: boolean,
  workKeys: readonly string[],
  scope: TurnScope,
  now: number,
): TurnDisclosure {
  const key = units[0]!.turnKey!;
  const contexts = units.map((unit) => unit.presentation!);
  const unsafe =
    contexts.some((context) => ['cancelled', 'failed', 'invalid', 'unknown'].includes(context.state)) || interrupted;
  const finals = units.filter((unit) => unit.final);
  const completed = contexts.every((context) => context.state === 'completed');
  // Codex folds once its work is confirmed complete or a final answer starts streaming; Claude only on
  // confirmed success. Anything else (no provider metadata) stays visible.
  const eligible =
    (completed && contexts.every((context) => context.provider === 'codex' && context.phase !== undefined)) ||
    finals.some((unit) =>
      unit.presentation?.provider === 'codex'
        ? ['running', 'completed'].includes(unit.presentation.state)
        : unit.presentation?.provider === 'claude' && completed,
    );
  const work = units.filter((unit) => unit.work && (unit.part.type !== 'text' || unit.part.text.trim()));
  return {
    key,
    workKeys,
    innerKeys: work.map(activityMemberIdentity),
    firstWorkKey: workKeys[0],
    available: work.length > 0 && eligible,
    unsafe,
    invalid: contexts.some((context) => context.state === 'invalid'),
    activeAgent: units.some(
      (unit) =>
        unit.part.type === 'tool-call' &&
        toolKind(unit.part.toolName) === 'subagent' &&
        resolveToolStatus(unit.part, scope.pendingToolIds) === 'running',
    ),
    running: contexts.some((context) => context.state === 'running'),
    timing: verifiedTurnTiming(units, now),
  };
}

function boundaryUnit(messageId: string, scope: TurnScope): SourceUnit {
  return {
    rootThreadId: scope.rootThreadId,
    ancestors: scope.ancestors,
    key: `boundary:${messageId}`,
    messageId: `boundary:${messageId}`,
    blockKey: 'boundary',
    block: { type: 'text', text: '\n' },
    part: { type: 'text', text: '\n', running: false },
    work: false,
    final: false,
    protected: true,
    boundary: true,
  };
}

/**
 * The Compact transcript's whole model: activity groups, provider turns and the units each message shows.
 * Built from whatever messages are loaded, so a turn whose earlier items have not been paged in still
 * groups and folds on what is there; the next page only changes which units open the groups.
 */
export function buildTurnPresentation(
  messages: readonly DisplayMessage[],
  scope: TurnScope,
  now = Date.now(),
): TurnPresentation {
  let latestAssistant: string | undefined;
  for (const message of messages) if (message.type === 'assistant') latestAssistant = message.id;
  const byMessage = messages.map((message) => ({
    message,
    units: messageSourceUnits(message, scope, !!scope.isRunning && message.id === latestAssistant),
  }));
  const all = byMessage.flatMap(({ message, units }) => (units.length ? units : [boundaryUnit(message.id, scope)]));
  const sourceIndex = indexSourceTurns(all);
  const display = indexDisplayUnits(groupUnits(all, scope));
  const turns = new Map(
    [...sourceIndex.members].map(([key, units]) => [
      key,
      turn(units, sourceIndex.interrupted.has(key), display.work.get(key) ?? [], scope, now),
    ]),
  );
  const presentations: MessagePresentation[] = byMessage
    .filter(({ message }) => message.type === 'assistant')
    .map(({ message, units }) => ({
      messageId: message.id,
      native: !units.length,
      units: display.messages.get(message.id) ?? [],
    }));
  return {
    turns,
    messages: presentations,
    messagesById: new Map(presentations.map((entry) => [entry.messageId, entry])),
    unitOf: display.unitOf,
    sourcesByMessage: new Map(
      byMessage.filter(({ units }) => units.length).map(({ message, units }) => [message.id, units]),
    ),
  };
}
