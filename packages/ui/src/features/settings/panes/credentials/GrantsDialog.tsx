import { useState } from 'react';
import type { Credential, CredentialGrant } from '@qlan-ro/mainframe-types';
import { Button, RowActions } from '@/components/ui/button';
import { FieldMessage } from '@/components/ui/field-feedback';
import { FadeLabel } from '@/components/ui/fade-label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Name } from '@/features/credentials/Name';
import { problemText } from '@/features/credentials/problems';
import { credentialsApi } from '@/lib/api/credentials';
import { grantHolder, grantScope, type Grantees } from './grantees';
import { Holder } from './Holder';
import { useAsk } from './use-ask';

interface Props {
  credential: Credential;
  grants: CredentialGrant[];
  names: Grantees;
  worker: string;
  canApprove: boolean;
  onRemoved: () => void;
  onClose: () => void;
}

/** Whether a bot still lacks `access` in the chats it has not asked from. */
function lacksEveryChat({ grantee, access }: CredentialGrant, grants: CredentialGrant[]): boolean {
  if (grantee.kind !== 'bot') return false;
  return !grants.some(
    (other) =>
      other.duration === 'always' &&
      other.grantee.id === grantee.id &&
      (other.access === access || other.access === 'read_write'),
  );
}

type Changes = Pick<Props, 'credential' | 'worker' | 'onRemoved' | 'onClose'>;

/** The first control allows more or removes access, so Enter must not land on it by itself. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

/** Removing needs no approval. Allowing more only asks for it, and the approval window takes over. */
function useGrantChanges({ credential, worker, onRemoved, onClose }: Changes) {
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const request = useAsk(worker);

  async function allowEveryChat({ grantee, access }: CredentialGrant) {
    setProblem(null);
    if (grantee.kind !== 'bot') return;
    const change = {
      action: 'grant',
      credentialId: credential.id,
      grantee: { kind: grantee.kind, id: grantee.id },
      duration: 'always',
    } as const;
    if (await request.ask({ ...change, access: credential.access === 'read' ? 'read' : access })) onClose();
  }

  async function remove(grant: CredentialGrant) {
    setRemoving(true);
    setProblem(null);
    try {
      await credentialsApi.removeGrant(credential.id, grant.id);
      onRemoved();
    } catch (error) {
      setProblem(problemText(error, worker));
    } finally {
      setRemoving(false);
    }
  }

  return { allowEveryChat, remove, busy: removing || request.busy, problem: problem ?? request.problem?.text };
}

export function GrantsDialog({ credential, grants, names, worker, canApprove, onRemoved, onClose }: Props) {
  const { allowEveryChat, remove, busy, problem } = useGrantChanges({ credential, worker, onRemoved, onClose });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="credentials-grants" className="sm:max-w-lg" onOpenAutoFocus={focusDialog}>
        <DialogHeader>
          <DialogTitle className="pr-8">
            Who can use <Name text={credential.name} quoted />
          </DialogTitle>
          <DialogDescription>
            {grants.length
              ? 'Once you remove one, its next request is refused.'
              : 'Nobody yet. An agent that needs it asks, and Mainframe shows you the request.'}
          </DialogDescription>
        </DialogHeader>
        <FieldMessage error={problem} />
        {grants.length > 0 && (
          <ul className="-mx-1 max-h-80 divide-y divide-border overflow-y-auto px-1">
            {grants.map((grant) => (
              <GrantRow
                key={grant.id}
                grant={grant}
                names={names}
                busy={busy}
                onAlways={canApprove && lacksEveryChat(grant, grants) ? () => void allowEveryChat(grant) : undefined}
                onRemove={() => void remove(grant)}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface RowProps {
  grant: CredentialGrant;
  names: Grantees;
  busy: boolean;
  onAlways?: () => void;
  onRemove: () => void;
}

function GrantRow({ grant, names, busy, onAlways, onRemove }: RowProps) {
  const id = `credentials-grant-${grant.id}`;
  return (
    <li className="group flex items-center justify-between gap-4 py-3" data-testid={id}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          <Holder holder={grantHolder(grant, names)} />
        </p>
        <FadeLabel className="mt-0.5 text-xs text-muted-foreground">{grantScope(grant, names)}</FadeLabel>
      </div>
      <RowActions>
        {onAlways && (
          <Button variant="ghost" size="xs" disabled={busy} data-testid={`${id}-always`} onClick={onAlways}>
            Allow in every chat
          </Button>
        )}
        <Button variant="ghost" size="xs" disabled={busy} data-testid={`${id}-remove`} onClick={onRemove}>
          Remove
        </Button>
      </RowActions>
    </li>
  );
}
