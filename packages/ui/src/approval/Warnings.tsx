import type { ApprovalView } from '@/lib/tauri/approval-window';
import { Name } from '@/features/credentials/Name';
import { Warning } from '@/features/credentials/Warning';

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
          Mainframe has no keychain there, so the value goes into a file. Every program that runs as you on that
          computer can read it.
        </Warning>
      )}
      {grant?.delegated && (
        <Warning testId="approval-warning-delegated" title="Another session assigned this task">
          Open the session and read the task before approving.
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
