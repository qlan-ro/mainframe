import { askBeside } from '@/features/settings/panes/shared/ask-beside';
import type { ReactNode } from 'react';
import { MoreHorizontalIcon, RefreshCwIcon, ShareIcon, Trash2Icon } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';

import type { Asked } from './BotDialogs';
import type { BotRow } from './bot-rows';

function RowMenu({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" data-testid={testId} aria-label={label}>
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ActionProps {
  icon: ReactNode;
  /** Why it can't run now. The item stays and says so. */
  blocked?: string;
  destructive?: boolean;
  testId: string;
  onSelect: (event: Event) => void;
  children: ReactNode;
}

function Action({ icon, blocked, destructive, testId, onSelect, children }: ActionProps) {
  return (
    <DropdownMenuItem
      variant={destructive ? 'destructive' : 'default'}
      disabledReason={blocked}
      data-testid={testId}
      onSelect={onSelect}
    >
      {icon}
      {children}
    </DropdownMenuItem>
  );
}

interface MenuProps {
  row: BotRow;
  /** This person's role in a shared project, `unknown` while Cloud can't be reached. */
  role?: 'owner' | 'member' | 'unknown';
  ask: (asked: Asked) => void;
}

const NOT_NOW = {
  owner: undefined,
  member: 'Only the project owner can replace it.',
  unknown: 'This project is shared. You can replace it when Mainframe Cloud is reachable.',
};

export function CoordinatorMenu({ row, role, ask }: MenuProps) {
  return (
    <RowMenu label={`More for ${row.name}`} testId={`bot-menu-${row.id}`}>
      <Action
        icon={<RefreshCwIcon />}
        blocked={(role && NOT_NOW[role]) ?? row.fixed}
        testId="coordinator-replace-open"
        onSelect={() => ask({ what: 'replace', row })}
      >
        Replace…
      </Action>
    </RowMenu>
  );
}

interface BotMenuProps extends MenuProps {
  share?: (bot: ProjectBot) => void;
}

function Actions({ row, role, ask, share }: BotMenuProps) {
  const { id, bot, blocked } = row;
  return (
    <>
      {role === 'owner' && bot && share && (
        <Action icon={<ShareIcon />} testId={`bot-share-${id}`} onSelect={() => share(bot)}>
          Share template…
        </Action>
      )}
      <Action
        icon={<Trash2Icon />}
        destructive
        blocked={blocked}
        testId={`bot-remove-${id}`}
        onSelect={(event) => ask({ what: 'remove', row, anchor: askBeside(event) })}
      >
        Remove…
      </Action>
    </>
  );
}

export function BotMenu(props: BotMenuProps) {
  const { id, name } = props.row;
  if (props.row.shared && props.role !== 'owner') return null;
  return (
    <RowMenu label={`More for ${name}`} testId={`bot-menu-${id}`}>
      <Actions {...props} />
    </RowMenu>
  );
}
