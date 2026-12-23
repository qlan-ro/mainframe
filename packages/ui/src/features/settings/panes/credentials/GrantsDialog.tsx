import { useEffect, useState } from 'react';
import type { Credential, CredentialGrant } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Name } from '@/features/credentials/Name';
import { problemText } from '@/features/credentials/problems';
import { getChat } from '@/lib/api/chats';
import { credentialsApi } from '@/lib/api/credentials';
import { granteeName, grantScope, type Grantees } from './grantees';

interface Props {
  credential: Credential;
  grants: CredentialGrant[];
  names: Grantees;
  port: number;
  worker: string;
  onRemoved: () => void;
  onClose: () => void;
}

/** Titles of the chats the grants name. A chat that is gone keeps the word for it. */
function useChatTitles(port: number, grants: CredentialGrant[]) {
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const ids = Array.from(new Set(grants.flatMap(({ chatId }) => chatId ?? []))).join(' ');
  useEffect(() => {
    let current = true;
    const load = async (id: string) => {
      const title = await getChat(port, id).then(
        (chat) => chat.title || 'Untitled chat',
        () => 'A deleted chat',
      );
      if (current) setTitles((known) => new Map(known).set(id, title));
    };
    for (const id of ids.split(' ').filter(Boolean)) void load(id);
    return () => {
      current = false;
    };
  }, [port, ids]);
  return titles;
}

export function GrantsDialog({ credential, grants, names, port, worker, onRemoved, onClose }: Props) {
  const titles = useChatTitles(port, grants);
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
                    <Name text={granteeName(grant, names)} />
                  </p>
                  <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">
                    {grantScope(grant, titles.get(grant.chatId ?? '') ?? '…')}
                  </p>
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
