import type { ApprovalView } from '@/lib/tauri/approval-window';

function idsOf({ request, worker }: ApprovalView): Array<[string, string]> {
  const { credential, grant, valueFrom } = request;
  const ids: Array<[string, string | null | undefined]> = [
    ['Request', request.id],
    ['Worker', worker.name],
    ['Worker ID', request.workerId],
    ['Credential', credential?.id],
    ['Name', credential?.name],
    ['Old name', credential?.previousName],
    [grant?.grantee.kind === 'bot' ? 'Bot' : 'Granted to', grant?.grantee.id],
    ['Bot name', grant?.grantee.kind === 'bot' ? grant.granteeName : null],
    ['Project', grant?.projectId],
    ['Project name', grant?.projectName],
    ['Session', grant?.chatId],
    ['Device', valueFrom?.deviceId],
    ['Device name', valueFrom?.deviceName],
    ['New key', request.newPublicKey],
  ];
  return ids.flatMap(([label, id]) => (id ? [[label, id] as [string, string]] : []));
}

/** The signed fields that say nothing to most people, and the names in full. */
export function RequestIds({ view }: { view: ApprovalView }) {
  return (
    <details className="text-meta text-muted-foreground" data-testid="approval-ids">
      <summary className="w-fit cursor-pointer rounded-sm hover:text-foreground focus-visible:focus-line">
        Show details
      </summary>
      <dl className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
        {idsOf(view).map(([label, id]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd className="font-mono break-all select-text">
              <bdi>{id}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
