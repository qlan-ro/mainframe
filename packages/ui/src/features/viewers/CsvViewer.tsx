import { CenteredState } from '@/features/shared/CenteredState';
import { useEffect, useMemo, useState } from 'react';
import { parseCsv, isNumericColumn, type CsvRow } from './csv-parser';
import { CsvTable, type SortState } from './CsvTable';
import { CsvSource } from './CsvSource';
import { ViewerShell } from './ViewerShell';
import { EDITOR_COMMENT, EditorFind } from '@/features/editor/EditorFind';
import { FindField } from '@/features/workspace-tab/FindTool';
import { ViewChoice } from '@/features/workspace-tab/TabButtons';
import { tableFacts } from './viewer-status';
import { useFileTabNotes } from '@/features/editor/inline-comments/use-file-notes';

interface CsvViewerProps {
  content: string | null;
  path: string;
}

type CsvMode = 'preview' | 'source';

function nextSortDir(current: SortState['dir']): SortState['dir'] {
  if (current === null) return 'asc';
  if (current === 'asc') return 'desc';
  return null;
}

export function CsvViewer({ content, path }: CsvViewerProps) {
  const [mode, setMode] = useState<CsvMode>('preview');
  const [sort, setSort] = useState<SortState>({ colIndex: -1, dir: null });

  const { model } = useFileTabNotes({ filePath: path, source: content ?? '' });

  const parsed = useMemo(() => (content !== null ? parseCsv(content) : null), [content]);

  const { query, setQuery, filter } = useRowFilter(parsed?.rows.length ?? 0);
  const numericCols = useMemo(() => {
    if (!parsed) return new Set<number>();
    return new Set(parsed.headers.map((_, i) => i).filter((i) => isNumericColumn(parsed.rows, i)));
  }, [parsed]);

  const displayRows = useDisplayRows(parsed, filter, sort, numericCols);

  function handleHeaderClick(colIndex: number) {
    setSort((prev) => {
      if (prev.colIndex === colIndex) {
        return { colIndex, dir: nextSortDir(prev.dir) };
      }
      return { colIndex, dir: 'asc' };
    });
  }

  const totalRows = parsed?.rows.length ?? 0;
  const cols = parsed?.headers.length ?? 0;

  const source = mode === 'source';
  const tools = (
    <>
      <ViewChoice value={mode} onChange={setMode} testId="viewer-csv" />
      {source ? (
        <EditorFind />
      ) : (
        <FindField testId="viewer-csv" placeholder="Find rows" value={query} onChange={setQuery} />
      )}
    </>
  );

  return (
    <ViewerShell
      path={path}
      tools={tools}
      comment={source ? EDITOR_COMMENT : undefined}
      facts={parsed ? tableFacts({ rows: totalRows, cols, shown: displayRows.length }) : []}
    >
      <div data-testid="viewer-csv" className="flex h-full flex-col">
        {content === null ? (
          <CenteredState state="loading" message="Loading the table…" onRetry={null} />
        ) : mode === 'source' ? (
          <CsvSource content={content} path={path} model={model} />
        ) : !parsed || parsed.headers.length === 0 ? (
          <CenteredState state="empty" message="This table is empty." />
        ) : (
          <CsvTable
            headers={parsed.headers}
            rows={displayRows}
            numericCols={numericCols}
            sort={sort}
            onHeaderClick={handleHeaderClick}
            filter={filter}
            rawText={content}
            model={model}
          />
        )}
      </div>
    </ViewerShell>
  );
}

function useRowFilter(count: number) {
  const [query, edit] = useState('');
  const [settled, setSettled] = useState('');
  const setQuery = (value: string) => {
    edit(value);
    if (!value) setSettled('');
  };
  useEffect(() => {
    if (count < 500 || !query) return;
    const timer = setTimeout(() => setSettled(query), 150);
    return () => clearTimeout(timer);
  }, [count, query]);
  return { query, setQuery, filter: count < 500 ? query : settled };
}
function useDisplayRows(
  parsed: ReturnType<typeof parseCsv> | null,
  filter: string,
  sort: SortState,
  numericCols: Set<number>,
) {
  return useMemo((): CsvRow[] => {
    if (!parsed) return [];
    let rows = parsed.rows;

    if (filter.trim()) {
      const term = filter.toLowerCase();
      rows = rows.filter((row) => row.cells.some((cell) => cell.toLowerCase().includes(term)));
    }

    if (sort.colIndex >= 0 && sort.dir !== null) {
      const { colIndex, dir } = sort;
      const isNum = numericCols.has(colIndex);
      rows = [...rows].sort((a, b) => {
        const av = a.cells[colIndex] ?? '';
        const bv = b.cells[colIndex] ?? '';
        const cmp = isNum ? Number(av) - Number(bv) : av.localeCompare(bv);
        return dir === 'asc' ? cmp : -cmp;
      });
    }

    return rows;
  }, [parsed, filter, sort, numericCols]);
}
