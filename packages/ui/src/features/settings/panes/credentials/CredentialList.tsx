import { GlobeIcon, KeyRoundIcon, PencilIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import type { Credential, CredentialGrant } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Name } from '@/features/credentials/Name';
import { formatShortDate } from '@/features/cloud-team/cloud-errors';
import { RowMenu } from '../shared/SettingRow';
import { granteeName, type Grantees } from './grantees';
import type { Credentials } from './use-credentials';

export type RowAction = 'rename' | 'rules' | 'value' | 'grants' | 'remove';

interface Props {
  data: Credentials;
  canApprove: boolean;
  canStore: boolean;
  onAction: (action: RowAction, credential: Credential) => void;
}

export function CredentialList({ data, canApprove, canStore, onAction }: Props) {
  if (!data.list.length)
    return (
      <p className="py-6 text-sm text-muted-foreground" data-testid="credentials-empty">
        No credentials yet. Add one, and an agent that needs it asks you before the first use.
      </p>
    );
  return (
    <ul className="divide-y divide-border">
      {data.list.map((credential) => (
        <Row
          key={credential.id}
          credential={credential}
          grants={data.grants.get(credential.id) ?? []}
          names={data.names}
          canApprove={canApprove}
          canStore={canStore}
          onAction={onAction}
        />
      ))}
    </ul>
  );
}

interface RowProps extends Omit<Props, 'data'> {
  credential: Credential;
  grants: CredentialGrant[];
  names: Grantees;
}

function Row({ credential, grants, names, ...menu }: RowProps) {
  const { id, name, purpose, hosts, access, storedIn, lastUsedAt } = credential;
  return (
    <li className="group/row flex items-start justify-between gap-4 py-3" data-testid={`credentials-row-${id}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">
          <Name text={name} />
        </p>
        <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">
          {access === 'read' ? 'Read only' : 'Read and write'} on <Hosts hosts={hosts} />
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {purpose === 'voice' ? 'Only for voice conversations' : <Users grants={grants} names={names} />}
          {' · '}
          {lastUsedAt ? `Last used ${formatShortDate(lastUsedAt)}` : 'Not used yet'}
        </p>
        {storedIn === 'plaintext' && <p className="mt-0.5 text-xs text-warning">In a file without encryption</p>}
      </div>
      <Menu credential={credential} {...menu} />
    </li>
  );
}

const MOST_HOSTS = 3;

/** The first few; the rest stand in "Change hosts and access". A name breaks only when it fills a line. */
function Hosts({ hosts }: { hosts: string[] }) {
  const rest = hosts.length - MOST_HOSTS;
  return (
    <>
      {hosts.slice(0, MOST_HOSTS).map((host, index) => (
        <span key={host}>
          {index > 0 && ', '}
          <span className="inline-block max-w-full">{host}</span>
        </span>
      ))}
      {rest > 0 && ` and ${rest} more`}
    </>
  );
}

/** Who holds a grant, each once: a bot may have one for several chats. */
function Users({ grants, names }: { grants: CredentialGrant[]; names: Grantees }) {
  const users = Array.from(new Map(grants.map((grant) => [grant.grantee.id, granteeName(grant, names)])));
  if (!users.length) return 'Nobody can use it yet';
  return (
    <>
      Used by{' '}
      {users.map(([id, name], index) => (
        <span key={id}>
          {index > 0 && ', '}
          <Name text={name} />
        </span>
      ))}
    </>
  );
}

function Menu({ credential, canApprove, canStore, onAction }: Omit<RowProps, 'grants' | 'names'>) {
  const id = `credentials-row-${credential.id}`;
  const agent = credential.purpose === 'agent';
  const item = (action: RowAction) => ({
    'data-testid': `${id}-${action}`,
    onSelect: () => onAction(action, credential),
  });
  return (
    <RowMenu label={`More for ${credential.name}`} testId={`${id}-menu`}>
      {agent && (
        <DropdownMenuItem {...item('grants')}>
          <UsersIcon />
          Who can use it…
        </DropdownMenuItem>
      )}
      {agent && canApprove && (
        <>
          <DropdownMenuItem {...item('rename')}>
            <PencilIcon />
            Rename…
          </DropdownMenuItem>
          <DropdownMenuItem {...item('rules')}>
            <GlobeIcon />
            Change hosts and access…
          </DropdownMenuItem>
        </>
      )}
      {canApprove && canStore && (
        <DropdownMenuItem {...item('value')}>
          <KeyRoundIcon />
          Replace value…
        </DropdownMenuItem>
      )}
      <DropdownMenuItem variant="destructive" {...item('remove')}>
        <Trash2Icon />
        Remove…
      </DropdownMenuItem>
    </RowMenu>
  );
}
