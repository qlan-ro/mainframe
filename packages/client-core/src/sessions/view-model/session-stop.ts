/** What the clients say about a chat that a usage limit, a restart or a refused login stopped. */
import type { ProviderQuota, QueuedMessageRef, StoppedBy } from '@qlan-ro/mainframe-types';
import type { SessionItem } from './session-custom';
import { QUOTA_PROVIDERS } from '../../side-band/quota';

const DAY_MS = 24 * 60 * 60 * 1000;
export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export interface LimitStop {
  /** Epoch ms. Absent when the provider named no reset, or it has passed. */
  resetsAt?: number;
  /** The chat goes on at the reset without being asked. */
  byItself: boolean;
}

export function limitStop(stopped: StoppedBy | undefined, now: number): LimitStop | null {
  if (stopped?.by !== 'limit') return null;
  const { resetsAt, waitsForYou } = stopped;
  const byItself = resetsAt != null && !waitsForYou;
  return { byItself, resetsAt: resetsAt != null && (byItself || resetsAt > now) ? resetsAt : undefined };
}

/** Why a queued message waits for the person, or undefined when the chat sends it on by itself after the reset. */
export const queuePause = (ref: QueuedMessageRef, stopped: StoppedBy | undefined): string | undefined =>
  !ref.heldByWork && limitStop(stopped, 0)?.byItself ? undefined : ref.pauseReason;

/** `15:00` within a day, else `Friday at 15:00`: a weekly limit resets days from now. */
function resetTime(resetsAt: number, now: number): string {
  if (resetsAt - now < DAY_MS) return clock(resetsAt);
  return `${new Date(resetsAt).toLocaleDateString([], { weekday: 'long' })} at ${clock(resetsAt)}`;
}

/** `at 15:00` or `on Friday at 15:00`. */
export const resetWhen = (resetsAt: number, now: number): string =>
  `${resetsAt - now < DAY_MS ? 'at' : 'on'} ${resetTime(resetsAt, now)}`;

/** The list's word for it: `at 15:00`, `on Fri`, or `Limit` when it waits. */
export function limitWord({ byItself, resetsAt }: LimitStop, now: number): string {
  if (!byItself || resetsAt == null) return 'Limit';
  if (resetsAt - now < DAY_MS) return `at ${clock(resetsAt)}`;
  return `on ${new Date(resetsAt).toLocaleDateString([], { weekday: 'short' })}`;
}

/** The line above the message box. */
export function limitLine(stop: LimitStop, provider: string, now: number): string {
  if (stop.resetsAt == null) return 'Stopped at the usage limit';
  if (!stop.byItself) return `${provider} is at its limit until ${resetTime(stop.resetsAt, now)}`;
  return `Limit reached. Continues ${resetWhen(stop.resetsAt, now)}`;
}

/** The same line for a chat a restart cut off. */
export function restartLine(at: number, now: number): string {
  const day = new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `Cut off by a restart ${now - at < DAY_MS ? '' : `on ${day} `}at ${clock(at)}`;
}

const isFull = (quota: ProviderQuota, now: number) =>
  [quota.session, quota.weekly].some(
    (window) => window && window.usedPercent >= 100 && (window.resetsAt == null || window.resetsAt > now),
  );

/** Another agent that is set up and says its plan has room, or undefined. */
export function agentWithRoom(
  current: string,
  installed: readonly string[],
  quotas: Record<string, ProviderQuota | undefined>,
  now: number,
): { id: string; label: string } | undefined {
  return QUOTA_PROVIDERS.find(({ id }) => {
    const quota = quotas[id];
    return id !== current && installed.includes(id) && quota?.status === 'ok' && !isFull(quota, now);
  });
}

export const providerName = (adapterId: string): string =>
  QUOTA_PROVIDERS.find(({ id }) => id === adapterId)?.label ?? 'The agent';

export interface RestartedSession {
  id: string;
  title: string;
}

/** The sessions a restart after `settledAt` cut off, and when the last such restart was. */
export function restartedSessions(
  items: readonly SessionItem[],
  settledAt: number,
): { at: number; sessions: RestartedSession[] } {
  let at = settledAt;
  const sessions = new Map<string, RestartedSession>();
  for (const { id, remoteId, title, status, custom } of items) {
    if (status !== 'regular' || custom.stoppedBy?.by !== 'restart' || custom.stoppedBy.at <= settledAt) continue;
    if (custom.isRunning) continue;
    at = Math.max(at, custom.stoppedBy.at);
    sessions.set(remoteId ?? id, { id: remoteId ?? id, title: title || 'Untitled session' });
  }
  return { at, sessions: [...sessions.values()] };
}
