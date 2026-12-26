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
  const audience = row.shared ? row.audience : row.everywhere ? 'In all projects' : undefined;
  const worker = row.worker === 'This Mac' && !row.shared ? undefined : row.worker;
  if (!audience && !worker && !STATE[row.state]) return null;
  return (
    <FadeLabel className="max-w-full text-xs text-muted-foreground">
      {[audience, worker, STATE[row.state]].filter(Boolean).join(' · ')}
    </FadeLabel>
  );
}

interface OtherBotsProps {
  rows: BotRow[];
  /** The project's shared bots aren't read yet, so an empty list may not be the whole one. */
  incomplete: boolean;
  open: (row: BotRow) => void;
  children: ReactNode;
}
function Group({ rows, open, shared }: { rows: BotRow[]; open: (row: BotRow) => void; shared: boolean }) {
  if (!rows.length) return null;
  return (
    <SettingGroup title={shared ? 'Shared bots' : 'Your bots'}>
      {shared && (
        <p className="text-meta text-muted-foreground">
          Everyone who can use a shared bot can read all its conversations.
        </p>
      )}
      {rows.map((row) => (
        <SettingRow
          key={row.key}
          label={row.name}
          description={
            row.kind === 'coordinator'
              ? 'Coordinator'
              : aboutText(row) && <FadeLabel className="block">{aboutText(row)}</FadeLabel>
          }
          testId={'bot-row-' + row.id}
          onOpen={() => open(row)}
        >
          <BotPlace row={row} />
        </SettingRow>
      ))}
    </SettingGroup>
  );
}
export function OtherBots({ rows, incomplete, open, children }: OtherBotsProps) {
  return (
    <>
      <Group rows={rows.filter((row) => !row.shared)} open={open} shared={false} />
      <Group rows={rows.filter((row) => row.shared)} open={open} shared />
      {!rows.some((row) => row.kind !== 'coordinator') && !incomplete && (
        <p className="text-body text-muted-foreground" data-testid="project-bots-empty">
          No other bots yet. Each bot keeps its own instructions, memory and conversations.
        </p>
      )}
      {children}
    </>
  );
}
