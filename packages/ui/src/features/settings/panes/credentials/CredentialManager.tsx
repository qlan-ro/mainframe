import { useState } from 'react';
import type { Credential } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { removalText } from '@/features/credentials/problems';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { providerDisplayName } from '@/features/automations/steps/provider-copy';
import { deleteAutomationCredential } from '@/lib/api/automations';
import { AutomationCredentials, removalWarning } from './AutomationCredentials';
import { credentialsApi } from '@/lib/api/credentials';
import { mfToast } from '@/lib/toast';
import { CredentialForm } from './CredentialForm';
import { CredentialList, type RowAction } from './CredentialList';
import { GrantsDialog } from './GrantsDialog';
import { RequestList } from './RequestList';
import { CannotApprove } from './SignerNotice';
import { StorageNotice } from './StorageNotice';
import { useAsk } from './use-ask';
import type { Credentials } from './use-credentials';

interface Props {
  data: Credentials;
  workerId: string;
  worker: string;
  onChanged: () => void;
}

type Open = { action: Exclude<RowAction, 'value'> | 'create'; credential: Credential | null } | null;

export function CredentialManager({ data, workerId, worker, onChanged }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const { ask, busy, problem } = useAsk(worker);
  const canApprove = data.blocked === null;
  const canStore = data.status.storage === 'keychain' || data.status.storage === 'plaintext';

  function act(action: RowAction, credential: Credential) {
    if (action === 'value') void ask({ action: 'replace_value', credentialId: credential.id });
    else setOpen({ action, credential });
  }

  return (
    <>
      {data.blocked !== null && (
        <CannotApprove problem={data.blocked} status={data.status} worker={worker} onRetry={onChanged} />
      )}
      <StorageNotice status={data.status} worker={worker} overSsh={isPersonalSsh(workerId)} onChanged={onChanged} />
      <RequestList workerId={workerId} worker={worker} canApprove={canApprove} />
      <section className="grid gap-1">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold">Saved credentials</h2>
          {canApprove && (
            <Button
              variant="outline"
              size="sm"
              disabled={!canStore}
              data-testid="credentials-add"
              onClick={() => setOpen({ action: 'create', credential: null })}
            >
              Add…
            </Button>
          )}
        </div>
        {problem && (
          <p role="alert" className="text-sm text-fail">
            {problem.text}
          </p>
        )}
        <CredentialList data={data} canApprove={canApprove && !busy} canStore={canStore} onAction={act} />
      </section>
      <AutomationCredentials data={data} onRemove={(key) => act('remove', key)} />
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
    case 'remove':
      return (
        <RemoveDialog data={data} credential={credential} worker={worker} onRemoved={onChanged} onClose={onClose} />
      );
  }
}

interface RemoveProps {
  data: Credentials;
  credential: Credential;
  worker: string;
  onRemoved: () => void;
  onClose: () => void;
}

function RemoveDialog({ data, credential, worker, onRemoved, onClose }: RemoveProps) {
  const automation = credential.purpose === 'automation';
  const name = automation ? providerDisplayName(credential.name) : credential.name;
  async function remove() {
    onClose();
    try {
      if (automation) {
        await deleteAutomationCredential(credential.name);
        useAutomationsStore.getState().removeCredential(credential.name);
      } else await credentialsApi.remove(credential.id);
    } catch (error) {
      mfToast.error('The credential wasn’t removed', { description: removalText(error, worker) });
    }
    onRemoved();
  }
  return (
    <ConfirmDialog
      open
      destructive
      testid="credentials-remove"
      title={`Remove “${name}”?`}
      body={
        automation
          ? removalWarning(data, credential.name)
          : credential.purpose === 'voice'
            ? 'Its value is deleted, and a running voice conversation ends.'
            : 'Its value is deleted, and everyone who can use it loses access.'
      }
      confirmLabel="Remove"
      onConfirm={() => void remove()}
      onCancel={onClose}
    />
  );
}
