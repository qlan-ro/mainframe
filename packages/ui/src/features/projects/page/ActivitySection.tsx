import { formatCompactTime } from '../../sessions/compact-time';
import { useNow } from '@/lib/use-now';
import type { ActivityEntry } from './activity';
import { OverviewList } from './OverviewSection';
import { OverviewRow } from './OverviewRow';

interface Props {
  entries: readonly ActivityEntry[];
  open: (entry: ActivityEntry) => void;
}

export function ActivitySection({ entries, open }: Props) {
  const now = useNow();
  if (!entries.length) return null;
  return (
    <details className="py-4" data-testid="project-activity">
      <summary data-testid="project-activity-toggle" className="cursor-pointer text-title font-semibold">
        Activity
      </summary>
      <OverviewList label="Activity" testId="project-activity" items={entries} plain>
        {(entry) => (
          <OverviewRow
            key={entry.id}
            testId={`project-activity-${entry.id}`}
            title={
              <>
                <span className="font-medium">{entry.who}</span>{' '}
                <span className="text-muted-foreground">{entry.did}</span> {entry.what}{' '}
                {entry.excerpt && <span className="text-muted-foreground">{entry.excerpt}</span>}
              </>
            }
            lanes={[{ id: 'time', text: formatCompactTime(entry.at, now), className: 'w-10' }]}
            onOpen={() => open(entry)}
          />
        )}
      </OverviewList>
    </details>
  );
}
