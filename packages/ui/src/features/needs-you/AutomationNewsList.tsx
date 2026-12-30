import { X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useNow } from '@/lib/use-now';
import type { AutomationNews } from '../automations/contract';
import { useAutomationNews } from '../automations/data/use-automation-news';
import { useAutomationsNav } from '../automations/data/use-automations-nav';
import { didntRun } from '../automations/domain/late';
import { formatNextRun } from '../automations/domain/moments';
import { formatClock } from '@/lib/format-clock';
import { OverviewList } from '../projects/page/OverviewSection';
import { OverviewRow, type Lane } from '../projects/page/OverviewRow';

function outcome({ kind, text, reason }: AutomationNews): Lane {
  const lane = { id: 'outcome', className: 'w-72 text-left' };
  if (kind === 'missed') return { ...lane, text: didntRun(reason), className: `${lane.className} text-foreground` };
  if (kind === 'done') return { ...lane, text: text ?? 'Done' };
  return { ...lane, text: text ? `Failed: ${text}` : 'Failed', className: `${lane.className} text-fail` };
}

const isToday = (at: number, now: number) => new Date(at).toDateString() === new Date(now).toDateString();

/** What automations did since yesterday, as the daemon orders it: failures, what did not run, results. */
export function AutomationNewsList({ items }: { items: readonly AutomationNews[] }) {
  const now = useNow();
  const markSeen = useAutomationNews((s) => s.markSeen);
  function open({ automationId, runId }: AutomationNews) {
    const { openDetails, openHost } = useAutomationsNav.getState();
    openDetails(automationId, runId);
    openHost();
    void markSeen(automationId);
  }
  return (
    <OverviewList label="Automations since yesterday" testId="automation-news" items={items}>
      {(row) => (
        <OverviewRow
          key={row.automationId}
          testId={`automation-news-${row.automationId}`}
          icon={<Zap aria-hidden />}
          title={row.automationName}
          lanes={[
            outcome(row),
            {
              id: 'time',
              text: isToday(row.at, now) ? formatClock(row.at) : formatNextRun(row.at, now),
              className: 'w-24',
            },
          ]}
          onOpen={() => open(row)}
          actions={
            <Hint label="Dismiss">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Dismiss ${row.automationName}`}
                data-testid={`automation-news-${row.automationId}-dismiss`}
                onClick={() => void markSeen(row.automationId)}
              >
                <X />
              </Button>
            </Hint>
          }
        />
      )}
    </OverviewList>
  );
}
