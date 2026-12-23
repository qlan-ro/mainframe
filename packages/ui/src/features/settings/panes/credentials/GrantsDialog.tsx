import { useState } from 'react';
import type { Credential, CredentialGrant } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Name } from '@/features/credentials/Name';
import { problemText } from '@/features/credentials/problems';
import { credentialsApi } from '@/lib/api/credentials';
import { grantHolder, grantScope, type Grantees } from './grantees';
import { Holder } from './Holder';

interface Props {
  credential: Credential;
  grants: CredentialGrant[];
  names: Grantees;
  worker: string;
  onRemoved: () => void;
  onClose: () => void;
}

export function GrantsDialog({ credential, grants, names, worker, onRemoved, onClose }: Props) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove(grant: CredentialGrant) {
    setRemoving(grant.id);
    setProblem(null);
    try {
      await credentialsApi.removeGrant(credential.id, grant.id);
      onRemoved();
    } catch (error) {
      setProblem(problemText(error, worker));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="credentials-grants">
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
        {problem && (
          <p role="alert" className="text-sm text-fail">
            {problem}
          </p>
        )}
        {grants.length > 0 && (
          <ul className="-mx-1 max-h-80 divide-y divide-border overflow-y-auto px-1">
            {grants.map((grant) => (
              <li
                key={grant.id}
                className="flex items-center justify-between gap-4 py-3"
                data-testid={`credentials-grant-${grant.id}`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    <Holder holder={grantHolder(grant, names)} />
                  </p>
                  <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">{grantScope(grant, names)}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={removing !== null}
                  data-testid={`credentials-grant-${grant.id}-remove`}
                  onClick={() => void remove(grant)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
