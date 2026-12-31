/**
 * What a banner says about a session that asks, ended or failed while another app is in front, on any worker.
 * A request is told at once. Ends wait a minute and share one banner; one read meanwhile, on any device, is left out.
 */
import { approveText } from '@qlan-ro/mainframe-client-core/computer/notice';
import type { NotificationConfig } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { requestAsk } from '../needs-you/describe';
import { askLine } from '../needs-you/request-text';
import { attentionSession } from '../projects/consults/consult-chats';
import { workerSessionName } from '../projects/placed-name';
import { isNew, useReadMarks } from '../sessions/read-marks';
import { useWorkerSessions, type WorkerEntry } from '../sessions/runtime/worker-sessions';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';
import { attentionAt, raiseBanner } from './raise-banner';

export const SHARED_MS = 60_000;
/** An agent's own notice this shortly before the end already told it. */
const TOLD_MS = 15_000;

const REQUESTS = { permission: 'toolRequest', question: 'userQuestion', plan: 'planApproval' } as const;

const wants = <G extends keyof NotificationConfig>(group: G, key: keyof NotificationConfig[G]): boolean =>
  useSettingsStore.getState().general.notifications[group][key] === true;

/** What the session waits for. A wait for a key or a credential is a 'permission' without text. */
function askOf({ custom }: SessionItem): string | undefined {
  if (sessionStatus(custom) !== 'needs-you') return undefined;
  const { waitingReason: reason, waitingText, hasPending, computerWaiting } = custom;
  if (hasPending) {
    if (!reason || !wants('permission', REQUESTS[reason])) return undefined;
    return requestAsk(reason, waitingText)?.replace(/^Wants to /, 'Permission to ');
  }
  if (!wants('permission', 'toolRequest')) return undefined;
  return computerWaiting ? approveText(computerWaiting, 'the Mac’s') : 'Waiting for your answer';
}

interface Ended {
  workerId: string;
  chatId: string;
  unreadAt: string;
}

const itemOf = (entry: WorkerEntry | undefined, chatId: string) => entry?.items.find(({ id }) => id === chatId);
const titleOf = (entry: WorkerEntry, item: SessionItem) => workerSessionName(entry, item) || 'Untitled session';

function toTell({ workerId, chatId, unreadAt }: Ended) {
  const entry = useWorkerSessions.getState().workers[workerId];
  const item = itemOf(entry, chatId);
  if (!entry || !item || item.custom.unreadAt !== unreadAt || sessionStatus(item.custom) !== 'idle') return [];
  if (!isNew(useReadMarks.getState(), workerId, chatId, unreadAt)) return [];
  const { failedAt, failureReason, outcome } = item.custom;
  const failed = !!failedAt;
  const toldAt = attentionAt(workerId, chatId);
  if (!failed && toldAt !== undefined && Math.abs(Date.parse(unreadAt) - toldAt) <= TOLD_MS) return [];
  if (!wants('chat', failed ? 'sessionError' : 'taskComplete')) return [];
  return [{ workerId, chatId, title: titleOf(entry, item), failed, detail: failed ? failureReason : outcome }];
}

const sessions = (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`;

function tellEnds(ends: readonly Ended[]): void {
  const told = ends.flatMap(toTell);
  const failed = told.filter((end) => end.failed);
  const first = failed[0] ?? told[0];
  if (!first) return;
  const { workerId, chatId, title, detail } = first;
  const opens = { workerId, chatId };
  if (told.length === 1) {
    const body = first.failed ? (detail ? `Failed: ${detail}` : 'Failed') : detail || 'Finished';
    return raiseBanner(title, body, opens);
  }
  const finished = told.length - failed.length;
  const names = (list: typeof told) => list.map((end) => end.title).join(', ');
  if (failed.length === 0) return raiseBanner(`${sessions(finished)} finished`, names(told), opens);
  const rest = finished ? `, ${finished} finished` : '';
  raiseBanner(`${sessions(failed.length)} failed${rest}`, `Failed: ${names(failed)}`, opens);
}

/** The switches of the active worker are known. Until then nothing is told and nothing is lost. */
const switchesKnown = () => useSettingsStore.getState().generalLoaded;

function collectEnds() {
  let ends: Ended[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    if (!timer && switchesKnown()) tellEnds(ends.splice(0));
  };
  return {
    tell,
    add(end: Ended) {
      ends.push(end);
      timer ??= setTimeout(() => {
        timer = undefined;
        tell();
      }, SHARED_MS);
    },
    stop() {
      clearTimeout(timer);
      ends = [];
    },
  };
}

/** Follows every worker's list from now on. What waits or ended before is not news. */
export function watchSessions(): () => void {
  const startedAt = Date.now();
  const asks = new Map<string, string>();
  const known = new Set<string>();
  const seen = new Set<string>();
  const ends = collectEnds();
  let heard: Readonly<Record<string, WorkerEntry>> = {};

  const read = (workerId: string, entry: WorkerEntry, item: SessionItem) => {
    const key = JSON.stringify([workerId, item.id]);
    const ask = askOf(item);
    if (ask && asks.get(key) !== ask && (known.has(key) || item.custom.updatedAt > startedAt))
      raiseBanner(titleOf(entry, item), askLine(ask, false).text, { workerId, chatId: item.id });
    known.add(key);
    if (ask) asks.set(key, ask);
    else asks.delete(key);
    const { unreadAt } = item.custom;
    const end = key + unreadAt;
    if (!unreadAt || Date.parse(unreadAt) < startedAt || seen.has(end)) return;
    seen.add(end);
    if (attentionSession(workerId, item.id, entry.items, item.custom) === item.id)
      ends.add({ workerId, chatId: item.id, unreadAt });
  };

  const hear = () => {
    if (!switchesKnown()) return;
    const before = heard;
    heard = useWorkerSessions.getState().workers;
    for (const [workerId, entry] of Object.entries(heard)) {
      const last = before[workerId];
      if (!entry.online || entry === last) continue;
      const old = new Set(last?.online ? last.items : []);
      for (const item of entry.items) if (!old.has(item)) read(workerId, entry, item);
    }
  };
  hear();
  const stops = [
    useWorkerSessions.subscribe(hear),
    useSettingsStore.subscribe(({ generalLoaded }, before) => {
      if (!generalLoaded || before.generalLoaded) return;
      hear();
      ends.tell();
    }),
    ends.stop,
  ];
  return () => stops.forEach((stop) => stop());
}
