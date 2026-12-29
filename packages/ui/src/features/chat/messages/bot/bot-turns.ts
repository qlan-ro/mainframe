/** What a bot's chat shows of each turn, read once per model. */
import type { TurnModel, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';

export const LAUNCH_TOOL = 'mcp__mainframe__chat_launch';
const RESULT_KINDS = new Set(['html-preview', 'artifact', 'artifact-draft']);
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

/** Longer than a remark between two steps: an answer on its way, shown while it is written. */
const ANSWER_LENGTH = 400;

const toolName = ({ part }: TurnUnit) => (part.type === 'tool-call' ? part.toolName : '');

export const startsSession = (unit: TurnUnit) =>
  toolKind(toolName(unit)) === 'delegate' || toolName(unit) === LAUNCH_TOOL;
export const isResult = (unit: TurnUnit) => RESULT_KINDS.has(toolKind(toolName(unit)));
export const asksPerson = (unit: TurnUnit) =>
  ASKING_TOOLS.has(toolName(unit)) || toolKind(toolName(unit)) === 'move-request';
export const readsAsAnswer = ({ part }: TurnUnit) => part.type === 'text' && part.text.length > ANSWER_LENGTH;

export interface BotTurn {
  answered: boolean;
  steps: number;
  sessions: TurnUnit[];
  first?: TurnUnit;
  /** The newest thing the bot did or said. */
  last?: TurnUnit;
  lastText?: TurnUnit;
  lastMessageId: string;
}

const cache = new WeakMap<TurnModel, ReadonlyMap<string, BotTurn>>();

export function botTurns(model: TurnModel): ReadonlyMap<string, BotTurn> {
  const known = cache.get(model);
  if (known) return known;
  const turns = new Map<string, BotTurn>();
  for (const slice of model.slices.values()) {
    const turn = turns.get(slice.turnKey) ?? { answered: false, steps: 0, sessions: [], lastMessageId: '' };
    turns.set(slice.turnKey, turn);
    turn.lastMessageId = slice.messageId;
    if (slice.answer.length) turn.answered = true;
    for (const unit of unitsOf(slice)) {
      turn.last = unit;
      if (unit.part.type === 'text') turn.lastText = unit;
      if (unit.part.type !== 'tool-call') continue;
      turn.steps++;
      turn.first ??= unit;
      if (startsSession(unit)) turn.sessions.push(unit);
    }
  }
  cache.set(model, turns);
  return turns;
}

export function unitsOf(slice: {
  work: readonly TurnUnit[];
  markers: readonly TurnUnit[];
  answer: readonly TurnUnit[];
}): TurnUnit[] {
  return [...slice.work, ...slice.markers, ...slice.answer].sort((a, b) => a.index - b.index);
}
