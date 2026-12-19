import { UserBubble } from '../chat/messages/UserBubble';
import type { BotRow } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

type Props = { rows: readonly BotRow[]; sender: string; botName: string; empty: string };

function Message({ row, label }: { row: BotRow; label: string }) {
  const author = (
    <div className="mb-1 flex min-w-0 items-center gap-2 text-meta">
      <span className="truncate font-medium">{label}</span>
      {!row.complete && (
        <span className="shrink-0 text-live" role="status">
          Writing…
        </span>
      )}
    </div>
  );
  const body = <div className="text-body whitespace-pre-wrap wrap-anywhere select-text">{row.text}</div>;
  if (row.role === 'user') return <UserBubble attribution={author}>{body}</UserBubble>;
  if (row.role === 'tool') return <p className="text-meta wrap-anywhere text-muted-foreground">Tool · {row.text}</p>;
  return (
    <div className="min-w-0">
      {author}
      {body}
    </div>
  );
}

export function BotTranscript({ rows, sender, botName, empty }: Props) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="shared-bot-empty">
        {empty}
      </p>
    );
  }
  return (
    <ol aria-label="Conversation" data-testid="shared-bot-transcript" className="flex flex-col gap-5">
      {rows.map((row) => (
        <li key={row.id} data-testid={`shared-bot-row-${row.id}`} className="flex min-w-0 flex-col">
          <Message row={row} label={row.role === 'user' ? sender : botName} />
        </li>
      ))}
    </ol>
  );
}
