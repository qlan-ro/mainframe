import type { ReactNode } from 'react';
import { BotFace } from '@/components/ui/bot-face';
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
  const audience = row.shared ? row.audience : undefined;
  const worker = row.worker === 'This Mac' && !row.shared ? undefined : row.worker;
  if (!audience && !worker && !STATE[row.state]) return null;
  const place = !audience && worker && worker !== 'This Mac' ? 'On ' + worker : worker;
  return (
    <FadeLabel className="max-w-full text-xs text-muted-foreground">
      {[audience, place, STATE[row.state]].filter(Boolean).join(' · ')}
    </FadeLabel>
  );
}

interface OtherBotsProps {
  projectName: string;
  rows: BotRow[];
  /** The project's shared bots aren't read yet, so an empty list may not be the whole one. */
  incomplete: boolean;
  open: (row: BotRow) => void;
  children: ReactNode;
}
type GroupProps = Pick<OtherBotsProps, 'rows' | 'open' | 'projectName'> & { shared: boolean };

function Group({ rows, open, shared, projectName }: GroupProps) {
  if (!rows.length) return null;
  return (
    <SettingGroup
      title={shared ? 'Shared bots' : 'Your bots'}
      note={shared ? 'Everyone who can use one can read every chat with it.' : undefined}
    >
      {rows.map((row) => (
        <SettingRow
          key={row.key}
          label={row.name}
          icon={<BotFace face={row.face} size={28} />}
          description={
            row.kind === 'coordinator'
              ? 'Coordinates ' + projectName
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
export function OtherBots({ rows, incomplete, open, projectName, children }: OtherBotsProps) {
  return (
    <>
      <Group rows={rows.filter((row) => !row.shared)} open={open} projectName={projectName} shared={false} />
      <Group rows={rows.filter((row) => row.shared)} open={open} projectName={projectName} shared />
      {!rows.some((row) => row.kind !== 'coordinator') && !incomplete && (
        <p className="text-body text-muted-foreground" data-testid="project-bots-empty">
          No other bots yet. Each bot keeps its own instructions and chats.
        </p>
      )}
      {children}
    </>
  );
}
