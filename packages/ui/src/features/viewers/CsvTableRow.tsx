import { Fragment, type MouseEvent } from 'react';
import { MessageSquare, MessageSquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { UseFileNotesResult } from '@/features/editor/inline-comments/use-file-notes';
import { cn } from '@/lib/utils';
import { sliceCsvRowSource, type CsvRow } from './csv-parser';

interface RowProps {
  row: CsvRow;
  rawText: string;
  model: UseFileNotesResult;
  /** Shows the box of this comment. */
  onOpen: (id: string) => void;
}

/** Opens the row's comment, or starts one. */
function useRowComment({ row, rawText, model, onOpen }: RowProps) {
  const existing = model.getNotesForLine(row.startLine)[0];
  const { startLine, endLine } = row;
  const open = () =>
    onOpen(existing?.id ?? model.addNote({ startLine, endLine, lineContent: sliceCsvRowSource(rawText, row) }));
  return { existing, open };
}

function CommentMark(props: RowProps) {
  const { existing, open } = useRowComment(props);
  const Icon = existing ? MessageSquare : MessageSquarePlus;
  return (
    <button
      type="button"
      data-comment-button
      data-testid={`csv-note-${existing ? 'marker' : 'add'}-${props.row.startLine}`}
      aria-label={existing ? 'Open comment' : 'Add comment'}
      className={cn(
        'flex size-4 items-center justify-center',
        existing
          ? 'text-accent-ink'
          : 'text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-accent-ink',
      )}
      onClick={open}
    >
      <Icon className="size-3" aria-hidden />
    </button>
  );
}

function CommentButton(props: RowProps) {
  const { existing, open } = useRowComment(props);
  return (
    <Button
      size="xs"
      variant="outline"
      data-comment-button
      data-testid={existing ? 'csv-edit-comment' : 'csv-add-comment'}
      className="self-end"
      onClick={open}
    >
      <MessageSquarePlus />
      {existing ? 'Edit comment' : 'Comment'}
    </Button>
  );
}

function OpenRow({ headers, ...props }: RowProps & { headers: string[] }) {
  return (
    <td colSpan={headers.length + 1} className="border-b border-border px-3.5 py-1.5">
      <div className="flex gap-3">
        <dl className="grid flex-1 grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-6 gap-y-1.5">
          {headers.map((header, i) => (
            <Fragment key={i}>
              <dt className="break-words text-muted-foreground">{header}</dt>
              <dd className="break-words whitespace-pre-wrap">{props.row.cells[i]}</dd>
            </Fragment>
          ))}
        </dl>
        <CommentButton {...props} />
      </div>
    </td>
  );
}

function ClosedRow({ headers, numericCols, ...props }: RowProps & { headers: string[]; numericCols: Set<number> }) {
  return (
    <>
      {headers.map((_header, i) => (
        <td key={i} className="max-w-60 border-b border-border">
          {numericCols.has(i) ? (
            <span className="block truncate-fade py-1.5 pr-5 pl-3.5 text-right font-mono tabular-nums">
              {props.row.cells[i]}
            </span>
          ) : (
            // The end padding is what fades, so only a text that is cut off runs into it.
            <span className="block truncate-fade py-1.5 pr-5 pl-3.5">{props.row.cells[i]}</span>
          )}
        </td>
      ))}
      <td className="border-b border-border px-1.5 py-1.5 text-center">
        <CommentMark {...props} />
      </td>
    </>
  );
}

interface CsvTableRowProps extends RowProps {
  headers: string[];
  numericCols: Set<number>;
  even: boolean;
  open: boolean;
  onToggle: () => void;
}

/** One line of the table. A press opens it in place, as a list of its fields. */
export function CsvTableRow({ even, open, onToggle, numericCols, ...props }: CsvTableRowProps) {
  const { startLine } = props.row;
  function press(event: MouseEvent<HTMLElement>) {
    const selection = window.getSelection();
    const selecting = selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode);
    if (!selecting && !(event.target as Element).closest('button')) onToggle();
  }
  return (
    <tr
      data-comment-target
      data-testid={'csv-row-' + startLine}
      tabIndex={0}
      aria-expanded={open}
      onClick={press}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === 'Enter') onToggle();
      }}
      className={cn(
        'group mf-editor-selectable text-foreground',
        open ? 'bg-muted' : even ? 'bg-background hover:bg-primary/5' : 'bg-muted/40 hover:bg-primary/5',
      )}
    >
      <td className="border-r border-b border-border px-3.5 py-1.5 text-right align-top font-mono text-xs text-muted-foreground/50 tabular-nums">
        {startLine}
      </td>
      {open ? <OpenRow {...props} /> : <ClosedRow {...props} numericCols={numericCols} />}
    </tr>
  );
}
