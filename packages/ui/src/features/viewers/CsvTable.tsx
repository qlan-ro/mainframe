import { StateRow } from '@/features/shared/StateRow';
import { Fragment, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { NoteRow } from '@/features/editor/inline-comments/NoteRow';
import type { UseFileNotesResult } from '@/features/editor/inline-comments/use-file-notes';
import type { CsvRow } from './csv-parser';
import { CsvTableRow } from './CsvTableRow';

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
              <CsvTableRow
                row={row}
                rawText={rawText}
                model={model}
                headers={headers}
                numericCols={numericCols}
                even={rowIdx % 2 === 0}
                open={expanded === row.startLine}
                onToggle={() => setExpanded(expanded === row.startLine ? undefined : row.startLine)}
                onOpen={setOpenId}
              />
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
