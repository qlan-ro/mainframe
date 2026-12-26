import { useEffect } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Spinner } from '@/components/ui/spinner';
import { DAEMON_STATUS } from '@/features/daemon/daemon-status';
import { dayAndTime } from '@/features/daemon/last-answered';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import type { ProviderState } from './use-provider-states';
import type { WorkerState } from './use-worker-states';

const answerKey = (d: DaemonMeta) => 'mf:worker-answer:' + d.id;
const providersKey = (d: DaemonMeta) => 'mf:worker-providers:' + JSON.stringify([d.id, d.host]);

/** What the worker said about its providers the last time it answered. */
export function rememberedProviders(d: DaemonMeta): ProviderState | undefined {
  const saved = guardedLocalStorage.getItem(providersKey(d));
  if (!saved) return undefined;
  try {
    const state: unknown = JSON.parse(saved);
    if (state && typeof state === 'object' && 'names' in state) return state as ProviderState;
  } catch {
    // Older versions kept the names alone.
  }
  return { names: saved };
}

/** Keeps the last answer for the times the worker can't be asked. */
export function useRememberAnswer(d: DaemonMeta, state: WorkerState, providers?: ProviderState) {
  const answered = state === 'connected' && d.kind === 'remote';
  const at = answerKey(d);
  const key = providersKey(d);
  const value = providers && JSON.stringify(providers);
  useEffect(() => {
    if (answered) guardedLocalStorage.setItem(at, String(Date.now()));
  }, [answered, at]);
  useEffect(() => {
    if (answered && value) guardedLocalStorage.setItem(key, value);
  }, [answered, key, value]);
}

function Offline({ d }: { d: DaemonMeta }) {
  const last = Number(guardedLocalStorage.getItem(answerKey(d)));
  if (!last || !Number.isFinite(last)) return 'Offline';
  return 'Offline · Last answered ' + dayAndTime(last, Date.now());
}

interface WorkerStatusProps {
  d: DaemonMeta;
  state: WorkerState;
  /** What is known now, or what was known last while it isn't connected. */
  providers?: ProviderState;
  /** Its setup just finished and nobody has used it. */
  ready: boolean;
}

export function WorkerStatus({ d, state, providers, ready }: WorkerStatusProps) {
  if (state === 'needs-repair')
    return (
      <>
        <span className="text-fail">{DAEMON_STATUS[state].word}</span> · {d.label} no longer lets this Mac in
      </>
    );
  if (state === 'connecting')
    return (
      <span className="inline-flex items-center gap-1.5">
        <Spinner aria-hidden className="size-3" />
        Checking…
      </span>
    );
  if (state === 'unreachable') return <Offline d={d} />;
  const later = state === 'unknown' && !ready && 'Connects when used';
  if (providers?.problem)
    return (
      <>
        <span className="text-warning">{providers.problem}</span>
        {[providers.others, later].filter(Boolean).map((text) => ` · ${text}`)}
      </>
    );
  const lead = ready ? 'Ready' : state === 'connected' && DAEMON_STATUS.connected.word;
  return [lead, providers?.names, later].filter(Boolean).join(' · ');
}
