import { FadeLabel } from '@/components/ui/fade-label';
import { useWorkerSessions, type WorkerEntry } from '@/features/sessions/runtime/worker-sessions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

const SHOWN = 3;

const isBusy = ({ custom }: SessionItem) => !!(custom.isRunning || custom.hasPending);

function stateOf({ custom }: SessionItem) {
  if (custom.hasPending) return 'Waiting for you';
  return custom.isRunning ? 'Running' : undefined;
}

function projectOf({ custom }: SessionItem, entry: WorkerEntry) {
  return entry.projects.find((p) => p.id === custom.projectId)?.name;
}

/** The sessions a worker takes along: all of them once it is removed, the busy ones when it restarts. */
export function useAffectedSessions(id: string, repair: boolean) {
  const entry = useWorkerSessions((s) => s.workers[id]);
  const busy = entry?.items.filter(isBusy) ?? [];
  const idle = repair ? [] : (entry?.items.filter((item) => !isBusy(item)) ?? []);
  return { entry, affected: [...busy, ...idle] };
}

function heading(count: number, label: string, repair: boolean) {
  if (repair) return `${count === 1 ? 'This stops' : 'These stop'} if ${label} has to restart for an update`;
  return count === 1 ? '1 session leaves your sidebar' : `${count} sessions leave your sidebar`;
}

export function WorkerSessionsWarning({ id, label, repair = false }: { id: string; label: string; repair?: boolean }) {
  const { entry, affected } = useAffectedSessions(id, repair);
  if (!entry || !affected.length) return null;
  const more = affected.length - SHOWN;
  return (
    <section className="grid min-w-0 grid-cols-1 gap-1.5 text-body">
      <h3 className="text-label font-medium text-muted-foreground">
        {heading(affected.length, label, repair)}
        {!entry.online && ', as last seen'}
      </h3>
      <ul className="divide-y border-y">
        {affected.slice(0, SHOWN).map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-2">
            <FadeLabel>{item.title || 'Untitled session'}</FadeLabel>
            <span className="shrink-0 text-meta text-muted-foreground">
              {[stateOf(item), projectOf(item, entry)].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
        {more > 0 && <li className="py-2 text-muted-foreground">{more} more</li>}
      </ul>
    </section>
  );
}
