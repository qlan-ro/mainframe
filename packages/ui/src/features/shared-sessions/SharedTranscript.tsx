import { memo } from 'react';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import { RowGlyph } from '../chat/messages/turn/RowGlyph';
import { KIND_ICONS } from '../chat/messages/turn/tool-icons';
import { UserBubble } from '../chat/messages/UserBubble';
import { SharedMarkdown } from './SharedMarkdown';
import type { SharedRow } from './types';

const actions: Record<string, [string, string]> = {
  Read: ['Read', 'file'],
  read_file: ['Read', 'file'],
  Edit: ['Edited', 'file'],
  Write: ['Wrote', 'file'],
  Bash: ['Ran', 'command'],
  Grep: ['Searched', 'time'],
};
function name(row: SharedRow) {
  return row.text.split('\n', 1)[0] || 'Step';
}

function summary(rows: SharedRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = name(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, count], i) => {
      const words = actions[key];
      if (!words) return count === 1 ? key : count + ' × ' + key;
      const [verb, noun] = words;
      return (i === 0 ? verb : verb.toLowerCase()) + ' ' + count + ' ' + noun + (count === 1 ? '' : 's');
    })
    .join(', ');
}
function Steps({ rows }: { rows: SharedRow[] }) {
  const first = rows[0]!;
  const label = first.failed || first.complete ? summary(rows) : name(first);
  const line = (
    <TraceLine status={first.failed ? 'error' : undefined}>
      <TraceIcon>
        <RowGlyph icon={KIND_ICONS[toolKind(name(first))]} status={first.failed ? 'failed' : 'success'} />
      </TraceIcon>
      <TraceTitle>{label}</TraceTitle>
      {first.failed && <TraceDescription>failed</TraceDescription>}
    </TraceLine>
  );
  if (rows.length === 1 && !first.text.includes('\n')) return line;
  return (
    <TraceCollapsible defaultOpen={first.failed} data-testid={'shared-tool-' + first.id}>
      <TraceCollapsibleTrigger data-testid={'shared-steps-' + first.id}>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent guide={false}>
        {rows.map((row) => (
          <pre
            key={row.id}
            className="max-h-80 overflow-auto rounded-md border border-border bg-code-surface p-2.5 font-mono text-meta wrap-anywhere whitespace-pre-wrap text-foreground select-text"
          >
            {rows.length === 1 ? row.text.slice(row.text.indexOf('\n') + 1) : row.text}
          </pre>
        ))}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
/** A step folds only when the sharer's worker says it worked; an older one doesn't say. */
function groups(rows: readonly SharedRow[]) {
  const result: SharedRow[][] = [];
  for (const row of rows) {
    const last = result[result.length - 1];
    const folds = (r: SharedRow) => r.role === 'tool' && r.complete && r.failed === false;
    if (last && folds(last[0]!) && folds(row)) last.push(row);
    else result.push([row]);
  }
  return result;
}

const Row = memo(function Row({ role, text, complete, sender }: SharedRow & { sender: string }) {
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
      {groups(rows).map((group) => {
        const row = group[0]!;
        return (
          <li key={row.id} data-testid={`shared-row-${row.id}`} className="flex min-w-0 flex-col">
            {row.role === 'tool' ? <Steps rows={group} /> : <Row {...row} sender={sender} />}
          </li>
        );
      })}
    </ol>
  );
}
