import { getActiveBaseUrl } from './auth';

/**
 * First daemon release whose `POST /api/chats/{id}/resume` honors `waitFor=transcript` (and the
 * `initialWindow=true` tail that rides on it). The daemon advertises neither as a capability, and an
 * older daemon silently ignores the query and holds the response for the full lifecycle restart, so the
 * release number from the public `GET /health` is the only way to know the wait is the short one.
 */
export const TRANSCRIPT_READY_MIN_VERSION = '2.12.3';

/** Upper bound for the probe: a slow `/health` must not hold up a chat open that could attach right away. */
const PROBE_TIMEOUT_MS = 2000;
/** A daemon upgrade restarts the process under the same URL; re-read so the answer cannot go stale for long. */
const CACHE_TTL_MS = 5 * 60_000;

interface Entry {
  at: number;
  supported: Promise<boolean>;
}

const entries = new Map<string, Entry>();

function parseVersion(version: unknown): [number, number, number] | null {
  if (typeof version !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when `version` is at least `min`; an unreadable or development (`0.0.0`) version is not. */
export function versionAtLeast(version: unknown, min: string): boolean {
  const have = parseVersion(version);
  const need = parseVersion(min);
  if (!have || !need) return false;
  for (let i = 0; i < 3; i++) {
    if (have[i]! !== need[i]!) return have[i]! > need[i]!;
  }
  return true;
}

async function probe(base: string): Promise<boolean | null> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/health`, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown };
    return versionAtLeast(body.version, TRANSCRIPT_READY_MIN_VERSION);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the active daemon returns `resume?waitFor=transcript` as soon as history is restored.
 * Deduped per server and cached; an unanswered probe resolves false without being cached, which keeps
 * the open on the older path (attach immediately) rather than risking the full-lifecycle wait.
 */
export async function supportsTranscriptReady(): Promise<boolean> {
  const base = await getActiveBaseUrl();
  if (!base) return false;
  const cached = entries.get(base);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.supported;
  const supported = probe(base).then((answer) => {
    if (answer === null && entries.get(base)?.supported === supported) entries.delete(base);
    return answer === true;
  });
  entries.set(base, { at: Date.now(), supported });
  return supported;
}

/** Warm the answer while the chat list loads, so the first chat open does not pay the probe round trip. */
export function prefetchDaemonSupport(): void {
  void supportsTranscriptReady().catch(() => {});
}

export function resetDaemonSupport(): void {
  entries.clear();
}
