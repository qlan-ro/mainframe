/**
 * A build a Home on another worker asks of a private specialist on This Mac
 * (J42, X21). Only the typed question travels. Both checkouts are read before
 * sending: an exact, clean match sends at once (D58); anything else waits for
 * the person to choose the Mac's checkout or cancel. The receipt keeps the
 * revision the build was sent against.
 */
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { GitCheckoutStatus } from '@qlan-ro/mainframe-types';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { compareCheckouts } from '@/features/sessions/run-on/checkout';
import type { BuildProvenance, HomeRef } from './consult-links';
import { LOCAL_WORKER, type RemoteBot } from './placement-store';
import {
  ConsultUnreachable,
  dispatchConsult,
  forgetUnconfirmed,
  linkConsult,
  reachConsultHome,
  type ConsultHome,
  type RemoteConsult,
} from './remote-consult';
import { WorkerUnavailable, workerApi, workerLabel, type WorkerApi } from './worker-client';

type Checkout = GitCheckoutStatus;

const BUILD = /^\s*(?:@\S+\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:re)?build\b/i;

/** Only a build the person asked a This Mac specialist for, from a Home elsewhere. */
export function isMacBuild(home: HomeRef, bot: RemoteBot, question: string): boolean {
  if (bot.projectId === NO_PROJECT) return false;
  return bot.workerId === LOCAL_WORKER && home.workerId !== LOCAL_WORKER && BUILD.test(question);
}

/** The asking Home's checkout and the Mac's, read together. */
export interface Inputs {
  home: Checkout;
  mac: Checkout;
}

export interface BuildReview extends Inputs {
  homeLabel: string;
  macLabel: string;
  /** The checkouts changed after Send or after an earlier choice. */
  changed: boolean;
  differences: string[];
}

export interface BuildPrompts {
  signal?: AbortSignal;
  /** Resolves true to build the Mac's current checkout, false to cancel. */
  decide(review: BuildReview): Promise<boolean>;
  /** Resolves when it's time to try the Mac again; rejects when the person cancels. */
  retryLater(): Promise<void>;
}

export const cancelled = () => new ConsultRefused('Build cancelled. Nothing was sent.');

const verifiable = (c: Checkout) => c.isGitRepo && c.commit != null;
// Only a commit and a dirty-file count are readable; equal counts can still hide different edits.
const same = (a: Checkout, b: Checkout) =>
  a.isGitRepo === b.isGitRepo && a.commit === b.commit && a.uncommitted === b.uncommitted;
const sameInputs = (a: Inputs, b: Inputs) => same(a.home, b.home) && same(a.mac, b.mac);

/** The same commit with nothing uncommitted on either side: the Mac builds exactly what was asked. */
export const exactMatch = ({ home, mac }: Inputs) =>
  verifiable(home) && home.commit === mac.commit && home.uncommitted === 0 && mac.uncommitted === 0;

interface Sent {
  inputs: Inputs;
  decided: boolean;
  /** The Home's consults on the Mac before the send, to find its child after a lost reply. */
  before: Set<string>;
  build: BuildProvenance;
}
/** Builds sent without a confirmed reply, by Home, bot and question. In memory only. */
const unconfirmed = new Map<string, Sent>();

interface Attempt {
  signal?: AbortSignal;
  home: HomeRef;
  bot: RemoteBot;
  question: string;
  key: string;
  requested: Checkout;
  decided?: Inputs;
}

async function readHome(home: HomeRef): Promise<Checkout> {
  try {
    return await (await workerApi(home.workerId)).checkout(home.projectId);
  } catch {
    throw new ConsultRefused(
      `Couldn’t read the checkout on ${workerInSentence(workerLabel(home.workerId))}. Nothing was sent.`,
    );
  }
}

async function onMac<T>(api: WorkerApi, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof WorkerUnavailable) throw new ConsultUnreachable(error.message);
    throw new ConsultRefused(`Couldn’t read the checkout on ${workerInSentence(api.label)}. Nothing was sent.`);
  }
}

/** A child the Mac started for this build before its reply was lost. */
async function recover(a: Attempt, { api, remoteHome }: ConsultHome): Promise<RemoteConsult | undefined> {
  const sent = unconfirmed.get(a.key);
  if (!sent) return;
  const rows = await onMac(api, () => api.consults(a.bot.projectId, remoteHome));
  const child = rows.find((r) => r.botId === a.bot.botId && r.question === a.question && !sent.before.has(r.chatId));
  if (!child) return;
  unconfirmed.delete(a.key);
  return linkConsult(a.home, a.bot, a.question, { remoteHome, chatId: child.chatId, build: sent.build });
}

function review(a: Attempt, now: Inputs): BuildReview {
  const homeLabel = workerLabel(a.home.workerId);
  const macLabel = workerLabel(a.bot.workerId);
  const moved = !same(a.requested, now.home);
  const changed = moved || unconfirmed.has(a.key) || (a.decided != null && !sameInputs(a.decided, now));
  const notes = [
    ...(moved ? [`${homeLabel}’s checkout changed after you sent.`] : []),
    ...(changed && !moved ? ['The checkouts changed after you chose.'] : []),
    ...compareCheckouts(now.home, now.mac, { origin: homeLabel, worker: macLabel }).differences.map((d) => d.message),
  ];
  return { ...now, homeLabel, macLabel, changed, differences: notes };
}

async function send(a: Attempt, target: ConsultHome, now: Inputs): Promise<RemoteConsult> {
  const mac = now.mac;
  const build: BuildProvenance = { commit: mac.commit ?? '', branch: mac.branch, uncommitted: mac.uncommitted };
  if (now.home.commit !== mac.commit && now.home.commit) build.instead = now.home.commit;
  if (!unconfirmed.has(a.key)) {
    const before = await onMac(target.api, () => target.api.consults(a.bot.projectId, target.remoteHome));
    if (a.signal?.aborted) throw cancelled();
    const sent = { inputs: now, decided: a.decided != null, before: new Set(before.map((r) => r.chatId)), build };
    unconfirmed.set(a.key, sent);
  }
  if (a.signal?.aborted) throw cancelled();
  const row = await dispatchConsult(a.home, a.bot, a.question, target, unconfirmed.get(a.key)?.build ?? build);
  unconfirmed.delete(a.key);
  return row;
}

/** One pass: reach the Mac, recover a lost reply, reread both checkouts and send only on agreed inputs. */
async function attempt(a: Attempt): Promise<RemoteConsult | BuildReview> {
  const target = await reachConsultHome(a.home, a.bot);
  const recovered = await recover(a, target);
  if (recovered) return recovered;
  const now = {
    home: await readHome(a.home),
    mac: await onMac(target.api, () => target.api.checkout(a.bot.projectId)),
  };
  for (const [checkout, worker] of [
    [now.home, a.home.workerId],
    [now.mac, a.bot.workerId],
  ] as const)
    if (!verifiable(checkout))
      throw new ConsultRefused(
        `${workerLabel(worker)} has no Git commit to check the build against. Nothing was sent.`,
      );
  const agreed = a.decided ? sameInputs(a.decided, now) : same(a.requested, now.home) && exactMatch(now);
  return agreed ? send(a, target, now) : review(a, now);
}

async function untilReachable<T>(run: () => Promise<T>, prompts: BuildPrompts): Promise<T> {
  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ConsultUnreachable)) throw error;
    }
    await prompts.retryLater();
  }
}

export async function sendMacBuild(
  home: HomeRef,
  bot: RemoteBot,
  question: string,
  prompts: BuildPrompts,
): Promise<RemoteConsult> {
  const key = JSON.stringify([
    home.workerId,
    home.projectId,
    home.chatId,
    bot.workerId,
    bot.projectId,
    bot.botId,
    question,
  ]);
  const sent = unconfirmed.get(key);
  const a: Attempt = {
    signal: prompts.signal,
    home,
    bot,
    question,
    key,
    requested: sent?.inputs.home ?? (await readHome(home)),
  };
  if (sent?.decided) a.decided = sent.inputs;
  for (;;) {
    const result = await untilReachable(() => attempt(a), prompts);
    if ('link' in result) return result;
    if (prompts.signal?.aborted || !(await prompts.decide(result))) throw cancelled();
    // A new choice is a new request: the unconfirmed one never started a child.
    if (unconfirmed.delete(key)) forgetUnconfirmed(home, bot, question);
    a.decided = { home: result.home, mac: result.mac };
  }
}
