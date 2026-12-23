import type { ReactNode } from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import type { ApprovalView } from '@/lib/tauri/approval-window';
import { Name } from './Name';

function Warning({ testId, title, children }: { testId: string; title: ReactNode; children: ReactNode }) {
  return (
    <div
      className="flex gap-2.5 rounded-lg border border-warning-border bg-warning-surface px-3 py-2.5 text-sm"
      data-testid={testId}
    >
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="grid min-w-0 gap-0.5">
        <p className="font-medium text-warning">{title}</p>
        <p className="text-ink-secondary">{children}</p>
      </div>
    </div>
  );
}

/** What a person should stop at before approving. */
export function Warnings({ view }: { view: ApprovalView }) {
  const { action, valueFrom, storage, grant } = view.request;
  return (
    <>
      {valueFrom && (
        <Warning
          testId="approval-warning-held"
          title={
            <>
              Did you just send this from <Name text={valueFrom.deviceName} quoted />?
            </>
          }
        >
          The value came from that device and can’t be shown here. If it wasn’t you, decline.
        </Warning>
      )}
      {storage === 'plaintext' && (
        <Warning testId="approval-warning-plaintext" title="This worker saves the value without encryption">
          It has no keychain, so the value goes into a file. Every program that runs as you on that computer can read
          it.
        </Warning>
      )}
      {grant?.delegated && (
        <Warning testId="approval-warning-delegated" title="Another chat gave this chat its task">
          Approve only if you know what that task is.
        </Warning>
      )}
      {action === 'replace_key' && (
        <Warning testId="approval-warning-key" title="Decline unless you are moving approvals to another Mac">
          Whoever holds the new key can add, change and allow every credential on this worker.
        </Warning>
      )}
    </>
  );
}
