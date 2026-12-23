import type { ReactNode } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { SettingGroup } from '../../settings/panes/shared/SettingGroup';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
import type { BotRow } from './bot-rows';

const STATE: Partial<Record<BotRow['state'], string>> = {
  offline: 'Offline',
  missing: 'No longer there',
  retired: 'Worker removed',
};

const aboutText = (row: BotRow) => row.about || (row.state === 'loading' ? row.blocked : undefined);

/** Who can use the bot and where it runs. */
export function BotPlace({ row }: { row: BotRow }) {
  const audience = row.everywhere ? `${row.audience}, in all projects` : row.audience;
  return (
    <FadeLabel className="max-w-full text-xs text-muted-foreground">
      {[audience, row.worker, STATE[row.state]].filter(Boolean).join(' · ')}
    </FadeLabel>
  );
}

interface OtherBotsProps {
  rows: BotRow[];
  /** The project's shared bots aren't read yet, so an empty list may not be the whole one. */
  incomplete: boolean;
  open: (row: BotRow) => void;
  menu: (row: BotRow) => ReactNode;
  children: ReactNode;
}

/** Every bot besides the coordinator. A row opens its chat. */
export function OtherBots({ rows, incomplete, open, menu, children }: OtherBotsProps) {
  return (
    <SettingGroup title="Other bots">
      {rows.map((row) => (
        <SettingRow
          key={row.key}
          label={row.name}
          description={aboutText(row) && <FadeLabel className="block">{aboutText(row)}</FadeLabel>}
          testId={`bot-row-${row.id}`}
          onOpen={() => open(row)}
        >
          <BotPlace row={row} />
          {menu(row)}
        </SettingRow>
      ))}
      {!rows.length && !incomplete && (
        <p className="px-0.5 py-3 text-sm text-muted-foreground" data-testid="project-bots-empty">
          No other bots yet. Each bot keeps its own instructions, memory and conversations.
        </p>
      )}
      {children}
    </SettingGroup>
  );
}
