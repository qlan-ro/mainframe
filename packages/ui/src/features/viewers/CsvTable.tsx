import { StateRow } from '@/features/shared/StateRow';
import { Fragment, useState } from 'react';
import { ChevronsUpDown, MessageSquare, MessageSquarePlus } from 'lucide-react';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { NoteRow } from '@/features/editor/inline-comments/NoteRow';
import type { UseFileNotesResult } from '@/features/editor/inline-comments/use-file-notes';
import { sliceCsvRowSource, type CsvRow } from './csv-parser';

export type SortDir = 'asc' | 'desc' | null;

export interface SortState {
  colIndex: number;
  dir: SortDir;
}

interface CsvTableProps {
  headers: string[];
  rows: CsvRow[];
  numericCols: Set<number>;
  sort: SortState;
  onHeaderClick: (colIndex: number) => void;
  filter: string;
  rawText: string;
  model: UseFileNotesResult;
}

/** The trailing action cell: hover add-control, or a persistent marker when the row already has a note. */
function RowNoteAction({
  row,
  model,
  rawText,
  onOpen,
  expanded,
}: {
  row: CsvRow;
  model: UseFileNotesResult;
  rawText: string;
  expanded?: boolean;
  onOpen: (id: string) => void;
}) {
  const existing = model.getNotesForLine(row.startLine)[0];

  if (existing) {
    return (
      <button
        type="button"
        data-testid={expanded ? 'csv-edit-comment' : `csv-note-marker-${row.startLine}`}
        aria-label="Open comment"
        className={
          expanded
            ? 'mt-2 text-primary focus-visible:focus-line'
            : 'flex size-4 items-center justify-center text-accent-ink'
        }
        onClick={() => onOpen(existing.id)}
      >
        {expanded ? 'Edit comment' : <MessageSquare className="size-3" aria-hidden />}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={expanded ? 'csv-add-comment' : `csv-note-add-${row.startLine}`}
      aria-label="Add comment"
      className={
        expanded
          ? 'mt-2 text-primary focus-visible:focus-line'
          : 'flex size-4 items-center justify-center text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-accent-ink'
      }
      onClick={() => {
        const id = model.addNote({
          startLine: row.startLine,
          endLine: row.endLine,
          lineContent: sliceCsvRowSource(rawText, row),
        });
        onOpen(id);
      }}
    >
      {expanded ? 'Comment' : <MessageSquarePlus className="size-3" aria-hidden />}
    </button>
  );
}

export function CsvTable({ headers, rows, numericCols, sort, onHeaderClick, filter, rawText, model }: CsvTableProps) {
  const [expanded, setExpanded] = useState<number>();
  const [openId, setOpenId] = useState<string | null>(null);
  const openNote = openId ? model.notes.find((n) => n.id === openId) : undefined;
  const colCount = headers.length + 2;

  return (
    <div className="flex-1 overflow-auto">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 bg-card">
          <tr>
            <th className="w-10 border-r border-b border-border px-3.5 py-1.5 text-right font-mono text-xs text-muted-foreground/50 select-none">
              #
            </th>
            {headers.map((header, i) => {
              const isActive = sort.colIndex === i;
              const isNum = numericCols.has(i);
              return (
                <th
                  key={i}
                  data-testid={`viewer-csv-header-${header}`}
                  onClick={() => onHeaderClick(i)}
                  className={[
                    'cursor-pointer border-b border-border px-3.5 py-1.5 font-semibold select-none',
                    'hover:bg-muted',
                    isNum ? 'text-right' : 'text-left',
                    isActive ? 'text-foreground' : 'text-muted-foreground',
                  ].join(' ')}
                >
                  <span className={['inline-flex items-center gap-1', isNum ? 'flex-row-reverse' : ''].join(' ')}>
                    {header}
                    {isActive && sort.dir === 'asc' && <span className="text-xs text-accent-ink">▲</span>}
                    {isActive && sort.dir === 'desc' && <span className="text-xs text-accent-ink">▼</span>}
                    {isActive && <ChevronsUpDown className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />}
                  </span>
                </th>
              );
            })}
            <th className="w-8 border-b border-border" aria-label="Comments" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIdx) => (
            <Fragment key={row._index}>
              <tr
                data-testid={'csv-row-' + row.startLine}
                tabIndex={0}
                aria-expanded={expanded === row.startLine}
                onClick={(e) => {
                  if (!(e.target as Element).closest('button'))
                    setExpanded(expanded === row.startLine ? undefined : row.startLine);
                }}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && e.key === 'Enter') e.currentTarget.click();
                }}
                className={['group', rowIdx % 2 === 0 ? 'bg-background' : 'bg-muted/40', 'hover:bg-primary/5'].join(
                  ' ',
                )}
              >
                <td className="border-r border-b border-border px-3.5 py-1.5 text-right font-mono text-xs text-muted-foreground/50 tabular-nums">
                  {row.startLine}
                </td>
                {headers.map((_header, colIdx) => (
                  <td
                    key={colIdx}
                    className={[
                      'max-w-60 truncate border-b border-border px-3.5 py-1.5',
                      numericCols.has(colIdx) ? 'text-right font-mono text-xs tabular-nums' : 'text-left',
                      'text-foreground',
                    ].join(' ')}
                  >
                    {row.cells[colIdx] ?? ''}
                  </td>
                ))}
                <td className="border-b border-border px-1.5 py-1.5 text-center">
                  <RowNoteAction row={row} model={model} rawText={rawText} onOpen={setOpenId} />
                </td>
              </tr>
              {expanded === row.startLine && (
                <tr>
                  <td colSpan={colCount} className="p-3">
                    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-2">
                      {headers.map((header, i) => (
                        <Fragment key={i}>
                          <dt className="break-all text-muted-foreground">{header}</dt>
                          <dd className="whitespace-pre-wrap break-words">{row.cells[i]}</dd>
                        </Fragment>
                      ))}
                    </dl>
                    <RowNoteAction row={row} model={model} rawText={rawText} onOpen={setOpenId} expanded />
                  </td>
                </tr>
              )}
              {model.notes
                .filter((note) => note.unsent && note.startLine === row.startLine && note.id !== openId)
                .map((note) => (
                  <tr key={note.id}>
                    <td colSpan={colCount} className="border-b border-border p-0">
                      <NoteRow
                        note={note}
                        onOpen={() => setOpenId(note.id)}
                        onAdd={() => void model.addToMessage(note.id)}
                        onRemove={() => model.deleteNote(note.id)}
                      />
                    </td>
                  </tr>
                ))}
              {openNote && openNote.startLine === row.startLine && (
                <tr>
                  <td colSpan={colCount} className="border-b border-border bg-card p-0">
                    <InlineCommentWidget
                      text={openNote.text}
                      lineNumber={openNote.startLine}
                      endLine={openNote.endLine}
                      lineContent={openNote.lineContent}
                      onTextChange={(t) => model.setText(openNote.id, t)}
                      notice={openNote.notice}
                      onSave={() => void (model.addToMessage(openNote.id) && setOpenId(null))}
                      onClose={() => {
                        model.closeNote(openNote.id);
                        setOpenId(null);
                      }}
                      onDelete={() => {
                        model.deleteNote(openNote.id);
                        setOpenId(null);
                      }}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {rows.length === 0 && filter.trim() && (
            <tr data-testid="viewer-csv-empty">
              <td colSpan={colCount} className="px-3 py-1">
                <StateRow state="empty" message={`No rows match “${filter}”`} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
