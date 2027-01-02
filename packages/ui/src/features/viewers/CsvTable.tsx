import { RowBlocks } from '@/features/shared/RowBlocks';
import { StateRow } from '@/features/shared/StateRow';
import { Fragment, type ReactNode, useState } from 'react';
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

function columnWidths(headers: string[], rows: CsvRow[]) {
  const lengths = headers.map((header) => header.length + 3);
  for (const { cells } of rows) {
    for (let i = 0; i < headers.length; i++) {
      lengths[i] = Math.max(lengths[i]!, cells[i]?.length ?? 0);
    }
  }
  return lengths.map((length) => Math.min(15, Math.max(6, 2.5 + length / 2)));
}

function CsvGrid({ headers, rows, children }: Pick<CsvTableProps, 'headers' | 'rows'> & { children: ReactNode }) {
  const widths = columnWidths(headers, rows);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const gutter = 5;
  const comments = 2;
  const stretch = widths.reduce((best, width, i) => (width > widths[best]! ? i : best), 0);
  return (
    <div data-row-viewport className="min-h-0 flex-1 overflow-auto">
      <table
        className="w-full table-fixed border-collapse text-xs"
        style={{ minWidth: total + gutter + comments + 'rem' }}
      >
        <colgroup>
          <col style={{ width: gutter + 'rem' }} />
          {widths.map((width, i) => (
            <col key={i} style={{ width: i === stretch ? 'auto' : width + 'rem' }} />
          ))}
          <col style={{ width: comments + 'rem' }} />
        </colgroup>
        {children}
      </table>
    </div>
  );
}

export function CsvTable({ headers, rows, numericCols, sort, onHeaderClick, filter, rawText, model }: CsvTableProps) {
  const [expanded, setExpanded] = useState<number>();
  const [openId, setOpenId] = useState<string | null>(null);
  const colCount = headers.length + 2;
  const annotated = new Set(
    model.notes.filter((note) => note.unsent || note.id === openId).map((note) => note.startLine),
  );

  return (
    <CsvGrid headers={headers} rows={rows}>
      <CsvHeaders headers={headers} numericCols={numericCols} sort={sort} onHeaderClick={onHeaderClick} />
      <RowBlocks
        tableColumns={colCount}
        rows={rows}
        keep={(row) => row.startLine === expanded || annotated.has(row.startLine)}
        renderRow={(row, rowIdx) => (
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
            {annotated.has(row.startLine) && (
              <RowNotes model={model} colCount={colCount} line={row.startLine} openId={openId} setOpenId={setOpenId} />
            )}
          </Fragment>
        )}
      />
      {rows.length === 0 && filter.trim() && (
        <tbody>
          <tr data-testid="viewer-csv-empty">
            <td colSpan={colCount} className="px-3 py-1">
              <StateRow state="empty" message={`No rows match “${filter}”`} />
            </td>
          </tr>
        </tbody>
      )}
    </CsvGrid>
  );
}

function CsvHeaders({
  headers,
  numericCols,
  sort,
  onHeaderClick,
}: Pick<CsvTableProps, 'headers' | 'numericCols' | 'sort' | 'onHeaderClick'>) {
  return (
    <thead className="sticky top-0 z-10 bg-card">
      <tr>
        <th className="border-r border-b border-border px-3.5 py-1.5 text-right font-mono text-xs text-muted-foreground/50 select-none">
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
              <span
                className={['inline-flex max-w-full items-center gap-1', isNum ? 'flex-row-reverse' : ''].join(' ')}
              >
                <span className="truncate" title={header}>
                  {header}
                </span>
                {isActive && sort.dir === 'asc' && <span className="text-xs text-accent-ink">▲</span>}
                {isActive && sort.dir === 'desc' && <span className="text-xs text-accent-ink">▼</span>}
                {isActive && <ChevronsUpDown className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />}
              </span>
            </th>
          );
        })}
        <th className="border-b border-border" aria-label="Comments" />
      </tr>
    </thead>
  );
}

interface NoteProps {
  model: UseFileNotesResult;
  colCount: number;
  line: number;
  openId: string | null;
  setOpenId: (id: string | null) => void;
}

function RowNotes({ model, colCount, line, openId, setOpenId }: NoteProps) {
  const openNote = openId ? model.notes.find((n) => n.id === openId) : undefined;
  return (
    <>
      {model.notes
        .filter((note) => note.unsent && note.startLine === line && note.id !== openId)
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
      {openNote && openNote.startLine === line && (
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
    </>
  );
}
