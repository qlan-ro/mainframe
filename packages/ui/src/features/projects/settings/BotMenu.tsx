import { workerInSentence } from '@/lib/daemon/local-target';
import type { ReactNode } from 'react';
import { InfoIcon, PencilIcon, RefreshCwIcon, ShareIcon, Trash2Icon } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { RowMenu } from '../../settings/panes/shared/SettingRow';
import type { Asked } from './BotDialogs';
import type { BotRow } from './bot-rows';

interface ActionProps {
  icon: ReactNode;
  /** Why it can't run now. The item stays and says so. */
  blocked?: string;
  destructive?: boolean;
  testId: string;
  onSelect: () => void;
  children: ReactNode;
}

function Action({ icon, blocked, destructive, testId, onSelect, children }: ActionProps) {
  if (!blocked)
    return (
      <DropdownMenuItem
        variant={destructive ? 'destructive' : 'default'}
        data-testid={testId}
        onSelect={() => onSelect()}
      >
        {icon}
        {children}
      </DropdownMenuItem>
    );
  return (
    <DropdownMenuItem disabled className="items-start data-disabled:opacity-100">
      <span className="opacity-50">{icon}</span>
      <span className="grid gap-0.5">
        <span className="opacity-50">{children}</span>
        <span className="max-w-56 text-xs text-muted-foreground">{blocked}</span>
      </span>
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

function Actions({ row, role, ask, share }: MenuProps & { share: (bot: ProjectBot) => void }) {
  const { id, bot, shared, blocked } = row;
  if (shared && role !== 'owner')
    return (
      <Action icon={<InfoIcon />} testId={`bot-about-${id}`} onSelect={() => ask({ what: 'about', row })}>
        About
      </Action>
    );
  const gone = row.state === 'missing' ? `It’s no longer on ${workerInSentence(row.worker)}.` : undefined;
  return (
    <>
      <Action
        icon={<PencilIcon />}
        blocked={gone ?? blocked}
        testId={`bot-edit-open-${id}`}
        onSelect={() => ask({ what: 'edit', row })}
      >
        Edit…
      </Action>
      {role === 'owner' && bot && (
        <Action icon={<ShareIcon />} testId={`bot-share-${id}`} onSelect={() => share(bot)}>
          Share template…
        </Action>
      )}
      <Action
        icon={<Trash2Icon />}
        destructive
        blocked={blocked}
        testId={`bot-remove-${id}`}
        onSelect={() => ask({ what: 'remove', row })}
      >
        Remove…
      </Action>
    </>
  );
}

export function BotMenu(props: MenuProps & { share: (bot: ProjectBot) => void }) {
  const { id, name } = props.row;
  return (
    <RowMenu label={`More for ${name}`} testId={`bot-menu-${id}`}>
      <Actions {...props} />
    </RowMenu>
  );
}
