/** What a bot's chat shows of each turn, read once per model. */
import type { TurnModel, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { shownResult } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';

export const LAUNCH_TOOL = 'mcp__mainframe__chat_launch';
const RESULT_KINDS = new Set(['html-preview', 'artifact', 'artifact-draft']);
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

/** Longer than a remark between two steps: an answer on its way, shown while it is written. */
const ANSWER_LENGTH = 400;

const toolName = ({ part }: TurnUnit) => (part.type === 'tool-call' ? part.toolName : '');

/** What the bot set going, as a card under its answer: a session, or an automation the person decides on. */
export const makesCard = (unit: TurnUnit) =>
  ['delegate', 'automation-proposal'].includes(toolKind(toolName(unit))) || toolName(unit) === LAUNCH_TOOL;
const isResult = (unit: TurnUnit) => RESULT_KINDS.has(toolKind(toolName(unit)));
const asksPerson = (unit: TurnUnit) => ASKING_TOOLS.has(toolName(unit)) || toolKind(toolName(unit)) === 'move-request';

/** A result the bot shows in a form of its own. One that failed is a step: the bot tries again or says so. */
const showsResult = ({ part }: TurnUnit) =>
  part.type === 'tool-call' && toolKind(part.toolName) === 'shown-result' && shownResult(part) !== null;

/** How a step shows beside the answers. Every other step only shows in the steps view. */
export function standsOut(unit: TurnUnit): 'picture' | 'event' | 'card' | 'shown' | 'result' | undefined {
  if (unit.part.type === 'image') return 'picture';
  if (asksPerson(unit)) return 'event';
  if (makesCard(unit)) return 'card';
  if (showsResult(unit)) return 'shown';
  return isResult(unit) ? 'result' : undefined;
}

/** What stands under a finished turn's answer: what it shows, then what it set going. */
export const belowAnswer = ({ shown, cards }: BotTurn): readonly TurnUnit[] => [...shown, ...cards];

interface Sought {
  toolCallId?: string;
  /** The item whose text is looked for. */
  itemId?: string;
}

/** Whether what a jump looks for only shows in the steps view. `texts`: the remarks kept beside the answers. */
export function onlyInSteps(
  { work, answer }: { work: readonly TurnUnit[]; answer: readonly TurnUnit[] },
  { toolCallId, itemId }: Sought,
  texts: ReadonlySet<string>,
): boolean {
  if (toolCallId) {
    const call = work.find(({ part }) => part.type === 'tool-call' && part.toolCallId === toolCallId);
    // A card doesn't show the text it stands for.
    return call !== undefined && (itemId !== undefined || !standsOut(call));
  }
  const text = itemId === undefined ? undefined : work.find((unit) => unit.itemId === itemId);
  return text ? !texts.has(text.key) : !answer.length && !work.some(standsOut);
}

export const readsAsAnswer = ({ part }: TurnUnit) => part.type === 'text' && part.text.length > ANSWER_LENGTH;

export interface BotTurn {
  answered: boolean;
  steps: number;
  cards: TurnUnit[];
  shown: TurnUnit[];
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
    const turn = turns.get(slice.turnKey) ?? { answered: false, steps: 0, cards: [], shown: [], lastMessageId: '' };
    turns.set(slice.turnKey, turn);
    turn.lastMessageId = slice.messageId;
    if (slice.answer.length) turn.answered = true;
    for (const unit of unitsOf(slice)) {
      turn.last = unit;
      if (unit.part.type === 'text') turn.lastText = unit;
      if (unit.part.type !== 'tool-call') continue;
      turn.steps++;
      turn.first ??= unit;
      if (makesCard(unit)) turn.cards.push(unit);
      if (!showsResult(unit)) continue;
      turn.answered = true;
      turn.shown.push(unit);
    }
  }
  cache.set(model, turns);
  return turns;
}

/**
 * The turn the bot works in. `runAfter`: the message this run began after. A turn that had ended with that message
 * stays the last one until the next says something, and is not worked in.
 */
export function workingTurn(model: TurnModel, runAfter: string | null | undefined): string | undefined {
  const { runningKey = '' } = model;
  const over =
    model.turns.get(runningKey)?.lastMessageId === runAfter &&
    botTurns(model).get(runningKey)?.last?.part.type === 'text';
  return over ? undefined : runningKey || undefined;
}

export function unitsOf(slice: {
  work: readonly TurnUnit[];
  markers: readonly TurnUnit[];
  answer: readonly TurnUnit[];
}): TurnUnit[] {
  return [...slice.work, ...slice.markers, ...slice.answer].sort((a, b) => a.index - b.index);
}
