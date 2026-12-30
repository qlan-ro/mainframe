/** Above the message box: a key was pasted, and it isn't in the message. */
import { useState } from 'react';
import { KeyRoundIcon, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { openSettings } from '@/features/settings/open-settings';
import { CredentialForm } from '@/features/settings/panes/credentials/CredentialForm';
import { credentialsApi } from '@/lib/api/credentials';
import { isWorkspace } from '@/lib/daemon/workspace';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { problemText } from '../problems';
import { reviewRequest } from '../review-request';
import type { PastedKey } from './use-pasted-key';

function useSave(worker: string) {
  const [form, setForm] = useState<{ inFile: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const cannot = (description: string) =>
    mfToast.error('Mainframe can’t save the key yet', {
      description,
      action: { label: 'Open Credentials', onClick: () => openSettings('credentials') },
    });
  async function open() {
    setBusy(true);
    try {
      const { storage } = await credentialsApi.status();
      if (storage === 'keychain' || storage === 'plaintext') setForm({ inFile: storage === 'plaintext' });
      else cannot(problemText({ code: storage === 'locked' ? 'keychain_locked' : 'keychain_unavailable' }, worker));
    } catch (error) {
      cannot(problemText(error, worker));
    } finally {
      setBusy(false);
    }
  }
  return { form, busy, open, close: () => setForm(null) };
}

export function PastedKeyNotice({ pasted, attach }: { pasted: PastedKey; attach: (text: string) => boolean }) {
  const workerId = useActiveWorkerId();
  const worker = workerLabel(workerId);
  const { form, busy, open, close } = useSave(worker);
  const { requestId } = pasted;
  const canSave = !!getHost().credentialApproval && !isWorkspace(workerId);
  return (
    <div
      role="alert"
      data-testid="composer-pasted-key"
      className="-order-1 mb-2.5 flex items-start gap-3 rounded-tile border border-warning-dot/45 bg-warning-dot/12 py-3 pr-2 pl-4"
    >
      <KeyRoundIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-1 text-body">
        <p className="font-medium text-foreground">This looks like a key, so it isn’t in your message</p>
        <p className="mt-0.5 text-ink-secondary">
          {requestId
            ? 'Paste it once more in the approval window. Then its name goes into your message.'
            : 'In the message the agent would see it, and it would stay in the chat.'}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {requestId && (
            <Button size="sm" data-testid="composer-pasted-key-review" onClick={() => void reviewRequest(requestId)}>
              Open approval window
            </Button>
          )}
          {canSave && !requestId && (
            <Button size="sm" busy={busy} data-testid="composer-pasted-key-save" onClick={() => void open()}>
              Save as credential…
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            data-testid="composer-pasted-key-paste"
            onClick={() => pasted.pasteAnyway(attach)}
          >
            Paste anyway
          </Button>
        </div>
      </div>
      <Hint label="Dismiss">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Dismiss"
          data-testid="composer-pasted-key-dismiss"
          onClick={pasted.letGo}
        >
          <X />
        </Button>
      </Hint>
      {form && (
        <CredentialForm
          kind="create"
          credential={null}
          worker={worker}
          inFile={form.inFile}
          onAsked={(request) => pasted.asked(request.id)}
          onClose={close}
        />
      )}
    </div>
  );
}
