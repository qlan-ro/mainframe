import { FadeLabel } from '@/components/ui/fade-label';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useUnreadStore } from '@/store/unread-store';
import { isNew, unseenFailure, useReadMarks } from '../sessions/read-marks';
import { CommandItem, CommandShortcut } from '@/components/ui/command';
import { formatCompactTime } from '../sessions/compact-time';
import { SessionRowTrailing } from '../sessions/SessionRowStatus';
import { sessionStatus } from '../sessions/view-model/session-status';
import type { SpotlightRow } from './use-spotlight-results';

function Snippet({ text, term }: { text: string; term: string }) {
  const offset = text.toLowerCase().lastIndexOf(term.toLowerCase());
  if (offset < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, offset)}
      <mark className="rounded-sm bg-warning/20 text-inherit">{text.slice(offset, offset + term.length)}</mark>
      {text.slice(offset + term.length)}
    </>
  );
}

function Age({ at }: { at: number }) {
  const now = useNow();
  return (
    <span className="min-w-7 shrink-0 text-right text-meta text-muted-foreground tabular-nums">
      {formatCompactTime(at, now)}
    </span>
  );
}

/** The sidebar's own rule: a failure nobody saw, or an unread session or side chat. */
function useUnread({ id, custom, sessionRef }: SpotlightRow, failed: boolean): boolean {
  const chatId = sessionRef?.id ?? id;
  const worker = sessionRef && sessionRef.workerId !== getActiveDaemon().id ? sessionRef.workerId : undefined;
  const here = useUnreadStore((s) => s.unread.has(chatId) || (!!custom?.sideChatId && s.unread.has(custom.sideChatId)));
  const there = useReadMarks((marks) => !!worker && isNew(marks, worker, chatId, custom?.unreadAt));
  return failed || (worker ? there : here);
}

export function SpotlightRowView({ row, onSelect }: { row: SpotlightRow; onSelect: (row: SpotlightRow) => void }) {
  const failed = useReadMarks(
    (marks) =>
      !!row.custom &&
      unseenFailure(marks, { id: row.sessionRef?.id ?? row.id, custom: row.custom }, row.sessionRef?.workerId),
  );
  const unread = useUnread(row, failed);
  const mono = ['file', 'symbol', 'change'].includes(row.type);
  return (
    <CommandItem
      asChild
      value={row.id}
      data-testid={row.testid}
      onSelect={() => onSelect(row)}
      className="flex-col items-stretch gap-0"
    >
      <div>
        <span className="flex min-w-0 items-center gap-2">
          <FadeLabel className={`flex-1 ${mono ? 'font-mono' : ''}`}>
            {row.match ? <Snippet text={row.title} term={row.match} /> : row.title}
          </FadeLabel>
          {row.sub && <FadeLabel className="max-w-[40%] text-meta text-muted-foreground">{row.sub}</FadeLabel>}
          {(row.status || row.tag) && (
            <span
              className={cn(
                'shrink-0 text-meta text-muted-foreground',
                row.status && 'flex size-5 items-center justify-center rounded-sm bg-muted font-mono',
              )}
            >
              {row.status ?? row.tag}
            </span>
          )}
          {!!row.at && <Age at={row.at} />}
          {row.custom && !row.tag && (
            <SessionRowTrailing
              rowKey={row.id}
              offline={false}
              updatedAt={row.custom.updatedAt}
              waitingReason={row.custom.waitingReason}
              stoppedBy={row.custom.stoppedBy}
              failed={failed}
              state={unread && sessionStatus(row.custom) === 'idle' ? 'unread' : sessionStatus(row.custom)}
            />
          )}
          {row.hint && <CommandShortcut>{row.hint}</CommandShortcut>}
        </span>
        {row.preview && (
          <FadeLabel className="text-meta text-muted-foreground">
            {row.preview.speaker}: <Snippet {...row.preview} />
          </FadeLabel>
        )}
      </div>
    </CommandItem>
  );
}
