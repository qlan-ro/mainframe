import { formatCompactTime } from '../../sessions/compact-time';
import { useNow } from '@/lib/use-now';
import type { ActivityEntry } from './activity';
import { OverviewList, OverviewSection } from './OverviewSection';
import { OverviewRow } from './OverviewRow';

interface Props {
  entries: readonly ActivityEntry[];
  open: (entry: ActivityEntry) => void;
}

export function ActivitySection({ entries, open }: Props) {
  const now = useNow();
  if (!entries.length) return null;
  return (
    <OverviewSection title="Activity" testId="project-activity">
      <OverviewList label="Activity" testId="project-activity" items={entries} first={0} plain>
        {(entry) => (
          <OverviewRow
            key={entry.id}
            testId={`project-activity-${entry.id}`}
            title={
              <>
                <span className="font-medium">{entry.who}</span>{' '}
                <span className="text-muted-foreground">{entry.did}</span> {entry.what}{' '}
                {entry.excerpt && (
                  <span className="text-muted-foreground @max-[34rem]/overview:hidden">“{entry.excerpt}”</span>
                )}
              </>
            }
            lanes={[{ id: 'time', text: formatCompactTime(entry.at, now), className: 'w-10' }]}
            onOpen={() => open(entry)}
          />
        )}
      </OverviewList>
    </OverviewSection>
  );
}
