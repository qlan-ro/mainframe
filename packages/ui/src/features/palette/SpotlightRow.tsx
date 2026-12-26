import { unseenFailure, useSeenFailures } from '../sessions/seen-failures';
import { CommandItem, CommandShortcut } from '@/components/ui/command';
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

export function SpotlightRowView({ row, onSelect }: { row: SpotlightRow; onSelect: (row: SpotlightRow) => void }) {
  const failed = useSeenFailures(
    (seen) =>
      !!row.custom &&
      unseenFailure(seen, { id: row.sessionRef?.id ?? row.id, custom: row.custom }, row.sessionRef?.workerId),
  );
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
          <span title={row.title} className={`min-w-0 flex-1 truncate ${mono ? 'font-mono' : ''}`}>
            {row.title}
          </span>
          {row.sub && (
            <span title={row.sub} className="max-w-[40%] truncate text-meta text-muted-foreground">
              {row.sub}
            </span>
          )}
          {(row.status || row.tag) && (
            <span className="shrink-0 text-meta text-muted-foreground">{row.status ?? row.tag}</span>
          )}
          {row.custom && (
            <SessionRowTrailing
              rowKey={row.id}
              offline={false}
              updatedAt={row.custom.updatedAt}
              waitingReason={row.custom.waitingReason}
              failed={failed}
              state={failed && sessionStatus(row.custom) === 'idle' ? 'unread' : sessionStatus(row.custom)}
            />
          )}
          {row.hint && <CommandShortcut>{row.hint}</CommandShortcut>}
        </span>
        {row.preview && (
          <span className="truncate text-meta text-muted-foreground">
            {row.preview.speaker} · <Snippet {...row.preview} />
          </span>
        )}
      </div>
    </CommandItem>
  );
}
