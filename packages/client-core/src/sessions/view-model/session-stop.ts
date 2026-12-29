/** What the clients say about a chat its provider's usage limit stopped. */
import type { ProviderQuota, StoppedBy } from '@qlan-ro/mainframe-types';
import type { SessionItem } from './session-custom';
import { QUOTA_PROVIDERS } from '../../side-band/quota';

const DAY_MS = 24 * 60 * 60 * 1000;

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

/** `15:00` within a day, else `Friday at 15:00`: a weekly limit resets days from now. */
function resetTime(resetsAt: number, now: number, clock: (at: number) => string): string {
  if (resetsAt - now < DAY_MS) return clock(resetsAt);
  return `${new Date(resetsAt).toLocaleDateString([], { weekday: 'long' })} at ${clock(resetsAt)}`;
}

/** `at 15:00` or `on Friday at 15:00`. */
export const resetWhen = (resetsAt: number, now: number, clock: (at: number) => string): string =>
  `${resetsAt - now < DAY_MS ? 'at' : 'on'} ${resetTime(resetsAt, now, clock)}`;

/** The list's word for it: `at 15:00`, `on Fri`, or `Limit` when it waits. */
export function limitWord({ byItself, resetsAt }: LimitStop, now: number, clock: (at: number) => string): string {
  if (!byItself || resetsAt == null) return 'Limit';
  if (resetsAt - now < DAY_MS) return `at ${clock(resetsAt)}`;
  return `on ${new Date(resetsAt).toLocaleDateString([], { weekday: 'short' })}`;
}

/** The line above the message box. */
export function limitLine(stop: LimitStop, provider: string, now: number, clock: (at: number) => string): string {
  if (stop.resetsAt == null) return `${provider} was at its limit`;
  if (!stop.byItself) return `${provider} is at its limit until ${resetTime(stop.resetsAt, now, clock)}`;
  return `Limit reached. Continues ${resetWhen(stop.resetsAt, now, clock)}`;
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
