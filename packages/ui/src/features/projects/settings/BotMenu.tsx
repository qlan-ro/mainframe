import type { ReactNode } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { RowMenu } from '../../settings/panes/shared/SettingRow';
import type { Asked } from './BotDialogs';
import type { BotRow } from './bot-rows';

function BlockedItem({ reason, children }: { reason: string; children: ReactNode }) {
  return (
    <DropdownMenuItem disabled className="flex-col items-start gap-0.5 data-disabled:opacity-100">
      <span className="opacity-50">{children}</span>
      <span className="max-w-56 text-xs font-normal text-muted-foreground">{reason}</span>
    </DropdownMenuItem>
  );
}

interface MenuProps {
  row: BotRow;
  shared: boolean;
  owner: boolean;
  ask: (asked: Asked) => void;
  share: (bot: ProjectBot) => void;
}

export function BotMenu({ row, shared, owner, ask, share }: MenuProps) {
  if (row.kind === 'shared') return null;
  const { bot, blocked } = row;
  const fixed = shared && !owner ? 'Only the project owner can replace it.' : row.fixed;
  return (
    <RowMenu label={`More for ${row.name}`} testId={`bot-menu-${row.id}`}>
      {row.kind === 'coordinator' ? (
        fixed ? (
          <BlockedItem reason={fixed}>Replace {row.name}…</BlockedItem>
        ) : (
          <DropdownMenuItem data-testid="coordinator-replace-open" onSelect={() => ask({ what: 'replace', row })}>
            Replace {row.name}…
          </DropdownMenuItem>
        )
      ) : (
        <>
          {shared && owner && bot && (
            <DropdownMenuItem data-testid={`bot-share-${row.id}`} onSelect={() => share(bot)}>
              Share as template…
            </DropdownMenuItem>
          )}
          {blocked ? (
            <BlockedItem reason={blocked}>Remove…</BlockedItem>
          ) : (
            <DropdownMenuItem
              variant="destructive"
              data-testid={`bot-remove-${row.id}`}
              onSelect={() => ask({ what: 'remove', row })}
            >
              Remove…
            </DropdownMenuItem>
          )}
        </>
      )}
    </RowMenu>
  );
}
