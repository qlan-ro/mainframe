import { memo } from 'react';
import { WrenchIcon } from 'lucide-react';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import { UserBubble } from '../chat/messages/UserBubble';
import { SharedMarkdown } from './SharedMarkdown';
import type { SharedRow } from './types';

/** The worker sends a tool call as its name, then its output from the second line on. */
function ToolRow({ id, text }: { id: string; text: string }) {
  const end = text.indexOf('\n');
  const line = (
    <TraceLine>
      <TraceIcon>
        <WrenchIcon />
      </TraceIcon>
      <TraceTitle>{end < 0 ? text : text.slice(0, end)}</TraceTitle>
    </TraceLine>
  );
  if (end < 0) return line;
  return (
    <TraceCollapsible data-testid={`shared-tool-${id}`}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent guide={false}>
        <pre className="max-h-80 overflow-auto rounded-md border border-border bg-code-surface p-2.5 font-mono text-mono wrap-anywhere whitespace-pre-wrap text-foreground select-text">
          {text.slice(end + 1)}
        </pre>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

const Row = memo(function Row({ id, role, text, complete, sender }: SharedRow & { sender: string }) {
  if (role === 'tool') return <ToolRow id={id} text={text} />;
  if (role === 'assistant') return <SharedMarkdown text={text} writing={!complete} />;
  const attribution = <span className="mb-1 self-end px-1 text-meta text-muted-foreground">{sender}</span>;
  return (
    <UserBubble attribution={attribution}>
      <div className="whitespace-pre-wrap select-text">{text}</div>
    </UserBubble>
  );
});

export function SharedTranscript({ rows, sender }: { rows: readonly SharedRow[]; sender: string }) {
  return (
    <ol aria-label="Conversation" data-testid="shared-transcript" className="flex flex-col gap-4">
      {rows.map((row) => (
        <li key={row.id} data-testid={`shared-row-${row.id}`} className="flex min-w-0 flex-col">
          <Row {...row} sender={sender} />
        </li>
      ))}
    </ol>
  );
}
