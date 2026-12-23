/**
 * Messages → turns, and the one rule for how a part of a turn stands. Going is
 * read from the session; how a turn ended, its time and cost, its answer and its
 * failed steps from the daemon's turn stamps (todo #467), which say the same
 * whatever window of the turn is loaded.
 */
import type { TurnFacts } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '../transcript-message';
import { failedSteps, hasUnknownStep, nestedPending, turnChildren, turnDrafts, workTools } from './turn-roles';
import { TurnCache } from './turn-cache';
import { draftTurns, type Draft, type Drafts } from './turn-drafts';
import { isOpenStep } from './tool-status';
import type { MainframeMessageMeta } from '../message-meta';
import { isMarkerUnit, messageMeta } from './turn-units';
import { taskResultStatuses } from '../../markers/task-results';
import { completesOf, completionsOf } from './completions';
import type { LoadedSkill, MessageSlice, PartEvidence, PartState, Turn, TurnModel, TurnScope, TurnUnit } from './types';

/**
 * How a part stands, from the first of these its evidence holds for. `liveChild`:
 * an agent, task or workflow it started is known to go on, which the daemon and
 * the child's own chat say and the messages don't.
 */
export function partState({ needsYou, live, ended }: PartEvidence, liveChild: boolean): PartState {
  if (needsYou) return 'needs-you';
  return live || liveChild ? 'going' : (ended ?? 'neutral');
}

const isOnItsWay = (meta: MainframeMessageMeta | undefined) =>
  meta?.pending === true && meta.steered !== true && meta.error === undefined;

interface Standing {
  readonly needsYou: boolean;
  /** The agent writes in it, or waits on the viewer in it. */
  readonly running: boolean;
  /** It belongs to the run in progress. */
  readonly inRun: boolean;
  readonly session: boolean;
}

/** The thread's pending requests a draft holds: on its own steps, and inside the agents it started. */
function pendingIn(draft: Draft, pending: ReadonlySet<string>): { own: boolean; nested: boolean } {
  let own = false;
  let nested = false;
  if (!pending.size) return { own, nested };
  for (const { part } of draft.units.flat()) {
    if (part.type !== 'tool-call') continue;
    if (pending.has(part.toolCallId)) own = true;
    else if (nestedPending(part, pending)) nested = true;
  }
  return { own, nested };
}

/**
 * A request belongs to the part that holds its call; one whose call has not
 * arrived yet, to the part that runs. A background agent's request, in an
 * earlier part, only holds that part open, as child work.
 */
function standings(
  { drafts, last }: Drafts,
  messages: readonly TranscriptMessage[],
  { pendingToolIds, isRunning: session = false, runAfter }: TurnScope,
): Map<Draft, Standing> {
  const held = new Map(drafts.map((draft) => [draft, pendingIn(draft, pendingToolIds)]));
  const unplaced = pendingToolIds.size > 0 && ![...held.values()].some(({ own, nested }) => own || nested);
  const start = typeof runAfter === 'string' ? messages.findIndex(({ id }) => id === runAfter) : -1;
  const seen = start >= 0 || runAfter === null;
  // The run a prompt on its way began holds nothing yet: the turn above it stays as it ended.
  const begun = seen && messages.some((message) => isOnItsWay(messageMeta(message)));
  return new Map(
    drafts.map((draft) => {
      const { own, nested } = held.get(draft)!;
      const isLast = draft === last;
      const needsYou = own || (isLast && (nested || (unplaced && session)));
      const inRun = session && ((isLast && !begun) || (seen && draft.index > start));
      return [draft, { needsYou, running: needsYou || (isLast && inRun), inRun, session }];
    }),
  );
}

/** The turn's prose that is its answer: by the stamp's role, or its role while the turn runs. */
function answersOf(draft: Draft, running: boolean): ReadonlySet<TurnUnit> {
  const role = ({ stamp }: TurnUnit) => (running ? (stamp?.liveRole ?? stamp?.role) : stamp?.role);
  return new Set(draft.units.flat().filter((unit) => role(unit) === 'answer'));
}

function turnOf(
  draft: Draft,
  standing: Standing,
  scope: TurnScope,
  answer: ReadonlySet<TurnUnit>,
  facts?: TurnFacts,
): Turn {
  const { running, needsYou, inRun, session } = standing;
  const units = draft.units.flat();
  const work = units.filter((unit) => !isMarkerUnit(unit) && !answer.has(unit));
  const tools = workTools(work);
  const drafts = turnDrafts(tools);
  const liveStep =
    session && work.some((unit) => unit.presentation?.state === 'running' && isOpenStep(unit, scope.pendingToolIds));
  const live = needsYou || inRun || liveStep;
  const ended = facts?.end;
  return {
    key: draft.key,
    running,
    needsYou,
    live,
    ...(ended && { ended }),
    unclear: hasUnknownStep(work, scope.pendingToolIds, live),
    durationMs: running ? undefined : facts?.durationMs,
    costUsd: facts?.costUsd,
    lastMessageId: draft.messages[draft.messages.length - 1]!.id,
    hasWork: work.length > 0,
    ...failedSteps(work, scope.pendingToolIds, live),
    children: turnChildren(tools, scope.pendingToolIds, live),
    ...(drafts.length > 0 && { drafts }),
    workKeys: work.map((unit) => unit.key),
  };
}

function slicesOf(draft: Draft, answer: ReadonlySet<TurnUnit>): MessageSlice[] {
  const parts = draft.messages.map((message, index) => {
    const units = draft.units[index]!;
    const hiddenPromptEvent = draft.notifications.get(message.id);
    const opens = hiddenPromptEvent === undefined ? undefined : completesOf(message);
    return {
      messageId: message.id,
      hiddenPromptEvent,
      ...(opens?.length && { opens }),
      work: units.filter((unit) => !isMarkerUnit(unit) && !answer.has(unit)),
      markers: units.filter(isMarkerUnit),
      answer: units.filter((unit) => answer.has(unit)),
    };
  });
  const answerStart = parts.findIndex((part) => part.answer.length > 0);
  const workHeader = parts.findIndex((part) => part.work.length > 0);
  let footer = parts.length - 1;
  while (footer >= 0 && !parts[footer]!.answer.length) footer--;
  return parts.map((part, index) => ({
    ...part,
    turnKey: draft.key,
    header: index === workHeader,
    ...(index === answerStart && { startsAnswer: true }),
    footer: index === (footer < 0 ? parts.length - 1 : footer),
    follows: draft.follows[index] === true,
  }));
}

const callsOf = new WeakMap<TranscriptMessage, ReadonlySet<string>>();
function callsIn(message: TranscriptMessage): ReadonlySet<string> {
  let calls = callsOf.get(message);
  if (!calls) {
    calls = new Set(message.content.flatMap((part) => (part.type === 'tool-call' ? [part.toolCallId] : [])));
    callsOf.set(message, calls);
  }
  return calls;
}

/**
 * Messages another element shows, by the stamps' `absorbedBy`, while every call that
 * shows it is loaded; and each skill's loaded text by the call that shows it.
 */
function absorption(messages: readonly TranscriptMessage[]) {
  const absorbedBy = new Map<string, readonly string[]>();
  const skills = new Map<string, LoadedSkill>();
  let loaded: Set<string> | undefined;
  for (const message of messages) {
    const meta = messageMeta(message);
    const calls = meta?.turn?.absorbedBy;
    if (!calls?.length) continue;
    loaded ??= new Set(messages.flatMap((each) => (each.role === 'assistant' ? [...callsIn(each)] : [])));
    if (!calls.every((call) => loaded!.has(call))) continue;
    absorbedBy.set(message.id, calls);
    if (meta?.skillLoaded) skills.set(calls[0]!, meta.skillLoaded);
  }
  return { absorbedBy, skills };
}

/**
 * The turn still in progress: the last one while the agent works or waits on the viewer in it, or, under a message
 * that was sent and has no answer yet, the newest turn of the run that goes on (the message joins it, or opens the
 * next turn once its answer comes).
 */
function inProgress(
  drafts: readonly Draft[],
  last: Draft | undefined,
  standing: ReadonlyMap<Draft, Standing>,
  turns: ReadonlyMap<string, Turn>,
): string | undefined {
  if (last) return standing.get(last)!.running || turns.get(last.key)!.live ? last.key : undefined;
  for (let index = drafts.length - 1; index >= 0; index--) {
    const draft = drafts[index]!;
    if (standing.get(draft)!.inRun || turns.get(draft.key)!.live) return draft.key;
  }
  return undefined;
}

export function buildTurns(
  messages: readonly TranscriptMessage[],
  scope: TurnScope,
  cache = new TurnCache(),
): TurnModel {
  cache.begin(scope);
  const drafted = draftTurns(messages, scope, cache);
  const { drafts, last } = drafted;
  const turns = new Map<string, Turn>();
  const slices = new Map<string, MessageSlice>();
  const standing = standings(drafted, messages, scope);
  for (const draft of drafts) {
    const stand = standing.get(draft)!;
    // A window can cut the turn's first item: its row then carries the facts.
    const facts = draft.facts ?? (draft.turnId === undefined ? undefined : scope.rows?.get(draft.turnId)?.facts);
    const state = JSON.stringify([stand, facts, draft.partStarts, draft.follows, [...draft.notifications]]);
    const built = cache.turn(draft.key, draft.messages, draft.units, state, () => {
      const answer = answersOf(draft, stand.running);
      return { turn: turnOf(draft, stand, scope, answer, facts), slices: slicesOf(draft, answer) };
    });
    turns.set(draft.key, built.turn);
    for (const slice of built.slices) slices.set(slice.messageId, slice);
  }
  cache.linked = completionsOf(messages, drafts, cache);
  const completions = cache.linked.result;
  cache.finish();
  const { absorbedBy, skills } = absorption(messages);
  return {
    turns,
    slices,
    absorbed: new Set(absorbedBy.keys()),
    absorbedBy,
    taskResults: taskResultStatuses(messages),
    skills,
    completions,
    runningKey: inProgress(drafts, last, standing, turns),
  };
}
