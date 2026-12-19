import { cn } from '@/lib/utils';
import type { BotRow } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

type Props = { rows: readonly BotRow[]; sender: string; botName: string; empty: string };

export function BotTranscript({ rows, sender, botName, empty }: Props) {
  if (rows.length === 0) {
    return (
      <p
        className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground"
        data-testid="shared-bot-empty"
      >
        {empty}
      </p>
    );
  }
  const labels = { user: sender, assistant: botName, tool: 'Tool' };
  return (
    <ol aria-label="Conversation" data-testid="shared-bot-transcript" className="flex flex-col gap-2">
      {rows.map((row) => (
        <li
          key={row.id}
          data-testid={`shared-bot-row-${row.id}`}
          className={cn(
            'rounded-md border border-border p-2.5 text-sm',
            row.role === 'tool' ? 'bg-code-surface' : row.role === 'user' ? 'bg-muted/40' : 'bg-card',
          )}
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-meta text-muted-foreground">
            <span className="min-w-0 truncate font-medium text-foreground">{labels[row.role]}</span>
            {!row.complete && (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-live" role="status">
                <span className="size-1.5 rounded-full bg-live" aria-hidden="true" />
                Writing…
              </span>
            )}
          </div>
          <div
            className={cn(
              'min-w-0 whitespace-pre-wrap break-words text-foreground select-text',
              row.role === 'tool' ? 'font-mono text-mono' : 'text-body',
            )}
          >
            {row.text}
          </div>
        </li>
      ))}
    </ol>
  );
}
