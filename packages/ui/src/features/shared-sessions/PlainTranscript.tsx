import { cn } from '@/lib/utils';
import { ROLE_LABELS, type SharedRow } from './types';

export interface PlainTranscriptProps {
  rows: readonly SharedRow[];
  emptyMessage?: string;
  testIdPrefix: string;
}

export function PlainTranscript({
  rows,
  emptyMessage = 'No messages in this branch yet.',
  testIdPrefix,
}: PlainTranscriptProps) {
  if (rows.length === 0) {
    return (
      <p
        className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground"
        data-testid={`${testIdPrefix}-empty`}
      >
        {emptyMessage}
      </p>
    );
  }

  return (
    <ol aria-label="Transcript messages" data-testid={`${testIdPrefix}-transcript`} className="flex flex-col gap-2">
      {rows.map((row) => (
        <li
          key={row.id}
          data-testid={`${testIdPrefix}-row-${row.id}`}
          className={cn(
            'rounded-md border border-border p-2.5 text-sm',
            row.role === 'tool' ? 'bg-code-surface' : row.role === 'user' ? 'bg-muted/40' : 'bg-card',
          )}
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-meta text-muted-foreground">
            <span className="font-medium text-foreground">{ROLE_LABELS[row.role]}</span>
            {!row.complete && (
              <span className="inline-flex items-center gap-1.5 text-live" role="status">
                <span className="size-1.5 rounded-full bg-live" aria-hidden="true" />
                Streaming…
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
