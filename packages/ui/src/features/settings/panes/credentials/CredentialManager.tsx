import { SearchItem } from '../shared/SearchItem';
import { useState } from 'react';
import type { Credential } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { removalText } from '@/features/credentials/problems';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { requestConfirm } from '@/lib/confirm-bridge';
import { SectionHeader } from '@/components/ui/section-header';
import { askBeside } from '../shared/ask-beside';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { providerDisplayName } from '@/features/automations/steps/provider-copy';
import { deleteAutomationCredential } from '@/lib/api/automations';
import { AutomationCredentials, removalWarning } from './AutomationCredentials';
import { credentialsApi } from '@/lib/api/credentials';
import { CredentialForm } from './CredentialForm';
import { CredentialList, type RowAction } from './CredentialList';
import { GrantsDialog } from './GrantsDialog';
import { RequestList } from './RequestList';
import { CannotApprove } from './SignerNotice';
import { StorageNotice } from './StorageNotice';
import { useAsk } from './use-ask';
import { FieldMessage } from '@/components/ui/field-feedback';
import type { Credentials } from './use-credentials';

interface Props {
  data: Credentials;
  workerId: string;
  worker: string;
  onChanged: () => void;
}

type Open = { action: Exclude<RowAction, 'value' | 'remove'> | 'create'; credential: Credential | null } | null;

export function CredentialManager({ data, workerId, worker, onChanged }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const { ask, busy, problem } = useAsk(worker);
  const canApprove = data.blocked === null;
  const canStore = data.status.storage === 'keychain' || data.status.storage === 'plaintext';

  function act(action: RowAction, credential: Credential, event: Event) {
    if (action === 'remove')
      void askRemove(data, credential, worker, askBeside(event)).then((removed) => removed && onChanged());
    else if (action === 'value') void ask({ action: 'replace_value', credentialId: credential.id });
    else setOpen({ action, credential });
  }

  return (
    <>
      {data.blocked !== null && (
        <CannotApprove problem={data.blocked} status={data.status} worker={worker} onRetry={onChanged} />
      )}
      <StorageNotice status={data.status} worker={worker} overSsh={isPersonalSsh(workerId)} onChanged={onChanged} />
      <SearchItem words="Requests">
        <RequestList workerId={workerId} worker={worker} canApprove={canApprove} />
      </SearchItem>
      <SearchItem words="Saved credentials add passwords tokens keys sites access grants">
        <section className="grid gap-1">
          <div className="flex items-center justify-between gap-4">
            <SectionHeader className="p-0">Saved credentials</SectionHeader>
            {canApprove && (
              <Button
                variant="outline"
                disabledReason={canStore ? undefined : 'Mainframe can’t save values on this worker yet'}
                data-testid="credentials-add"
                onClick={() => setOpen({ action: 'create', credential: null })}
              >
                Add…
              </Button>
            )}
          </div>
          <FieldMessage error={problem?.text} />
          <CredentialList data={data} canApprove={canApprove && !busy} canStore={canStore} onAction={act} />
        </section>
      </SearchItem>
      <SearchItem words="For automations keys">
        <AutomationCredentials data={data} onRemove={(key, event) => act('remove', key, event)} />
      </SearchItem>
      <OpenDialog open={open} data={data} worker={worker} onChanged={onChanged} onClose={() => setOpen(null)} />
    </>
  );
}

interface DialogProps extends Omit<Props, 'workerId'> {
  open: Open;
  onClose: () => void;
}

function OpenDialog({ open, data, worker, onChanged, onClose }: DialogProps) {
  if (!open) return null;
  const { action, credential } = open;
  const inFile = data.status.storage === 'plaintext';
  if (!credential || action === 'create')
    return <CredentialForm kind="create" credential={null} worker={worker} inFile={inFile} onClose={onClose} />;
  switch (action) {
    case 'rename':
    case 'rules':
      return <CredentialForm kind={action} credential={credential} worker={worker} inFile={inFile} onClose={onClose} />;
    case 'grants':
      return (
        <GrantsDialog
          credential={credential}
          grants={data.grants.get(credential.id) ?? []}
          names={data.names}
          worker={worker}
          canApprove={data.blocked === null}
          onRemoved={onChanged}
          onClose={onClose}
        />
      );
  }
}

async function askRemove(data: Credentials, credential: Credential, worker: string, anchor: HTMLElement) {
  const automation = credential.purpose === 'automation';
  async function remove() {
    try {
      await (automation ? deleteAutomationCredential(credential.name) : credentialsApi.remove(credential.id));
    } catch (error) {
      throw new Error(removalText(error, worker));
    }
  }
  const removed = await requestConfirm({
    anchor,
    title: 'Remove credential?',
    name: automation ? providerDisplayName(credential.name) : credential.name,
    body: automation
      ? removalWarning(data, credential.name)
      : credential.purpose === 'voice'
        ? 'Its value is deleted, and a running voice conversation ends.'
        : 'Its value is deleted, and everyone who can use it loses access.',
    action: remove,
    confirmLabel: 'Remove credential',
    pendingLabel: 'Removing…',
    destructive: true,
    testid: 'credentials-remove',
  });
  if (removed && automation) useAutomationsStore.getState().removeCredential(credential.name);
  return removed;
}
