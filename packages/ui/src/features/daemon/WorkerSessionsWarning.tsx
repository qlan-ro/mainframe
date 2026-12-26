import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';

export function WorkerSessionsWarning({ id, repair = false }: { id: string; repair?: boolean }) {
  const entry = useWorkerSessions((s) => s.workers[id]);
  const affected = entry?.items.filter(({ custom }) => !repair || custom.isRunning || custom.hasPending);
  if (!affected?.length) return null;
  return (
    <section className="grid gap-1 text-body">
      <h3>
        {repair ? 'If the worker restarts, work stops in these sessions.' : 'These sessions will leave your sidebar.'}
      </h3>
      {!entry?.online && <p className="text-meta text-muted-foreground">Last seen on this worker.</p>}
      <ul className="max-h-40 overflow-auto">
        {affected.map((item) => (
          <li key={item.id} className="break-words">
            {item.title || 'Untitled session'}
          </li>
        ))}
      </ul>
    </section>
  );
}
