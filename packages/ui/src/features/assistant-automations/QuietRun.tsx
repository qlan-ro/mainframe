/** "Check the open PRs: nothing new": all that a run without news shows in its assistant's chat. */
import type { AutomationQuietRun } from '@qlan-ro/mainframe-types';
import { timeMarker } from '@qlan-ro/mainframe-client-core/transcript/view-model/time-markers';
import type { BotExchangeEntry } from '@/features/chat/messages/BotExchanges';
import { lastBefore } from '@/features/chat/messages/bot-exchange-places';
import { Checkpoint } from '@/features/chat/messages/Checkpoint';
import { useThreadMessagesSelector } from '@/features/chat/view-model/message-data';

/** `previous`: when the run before it that found nothing new ended. */
function QuietRun({ run: { runId, name, at }, previous = 0 }: { run: AutomationQuietRun; previous?: number }) {
  const time = useThreadMessagesSelector((messages) => {
    const before = Math.max(previous, lastBefore(messages, at)?.createdAt?.getTime() ?? 0);
    const now = new Date();
    const ended = { createdAt: new Date(at) };
    return before
      ? timeMarker([{ createdAt: new Date(before) }, ended], 1, false, now)
      : timeMarker([ended], 0, true, now);
  });
  return (
    <div data-testid={`automation-quiet-run-${runId}`}>
      {time && <Checkpoint className="mf-tr-time mf-tr-clock text-(--mf-tr-muted) tabular-nums">{time}</Checkpoint>}
      <Checkpoint className="mf-tr-divider">{name}: nothing new</Checkpoint>
    </div>
  );
}

export const quietRunEntries = (runs: readonly AutomationQuietRun[]): BotExchangeEntry[] =>
  runs.map((run, i) => ({ id: run.runId, at: run.at, node: <QuietRun run={run} previous={runs[i - 1]?.at} /> }));
