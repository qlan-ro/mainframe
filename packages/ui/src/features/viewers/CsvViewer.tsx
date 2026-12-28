import { CenteredState } from '@/features/shared/CenteredState';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { parseCsv, isNumericColumn, type CsvRow } from './csv-parser';
import { CsvTable, type SortState } from './CsvTable';
import { CsvSource } from './CsvSource';
import { ViewerShell } from './ViewerShell';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { tableStatus } from './viewer-status';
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
  const [filtering, setFiltering] = useState(false);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<SortState>({ colIndex: -1, dir: null });

  const { model, commentsBar } = useFileTabNotes({ filePath: path, source: content ?? '' });

  const parsed = useMemo(() => (content !== null ? parseCsv(content) : null), [content]);

  const numericCols = useMemo(() => {
    if (!parsed) return new Set<number>();
    return new Set(parsed.headers.map((_, i) => i).filter((i) => isNumericColumn(parsed.rows, i)));
  }, [parsed]);

  const displayRows = useMemo((): CsvRow[] => {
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

  const filterControl = !filtering ? (
    <Hint label="Filter rows">
      <Button
        data-testid="viewer-filter"
        aria-label="Filter rows"
        variant="ghost"
        size="icon-xs"
        onClick={() => setFiltering(true)}
      >
        <Search />
      </Button>
    </Hint>
  ) : (
    <div className="inline-flex h-5 items-center gap-1 rounded-sm bg-muted px-2 has-[input:focus-visible]:focus-line-inset">
      <Search className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="text"
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setFilter('');
            setFiltering(false);
          }
        }}
        data-testid="viewer-csv-filter"
        placeholder="Filter rows"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="w-24 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
    </div>
  );

  const toggle = (
    <Segmented
      size="sm"
      value={mode}
      onChange={setMode}
      options={[
        { id: 'preview', label: 'Preview', testId: 'viewer-csv-preview-toggle' },
        { id: 'source', label: 'Source', testId: 'viewer-csv-source-toggle' },
      ]}
    />
  );

  return (
    <ViewerShell
      path={path}
      status={parsed ? tableStatus({ rows: totalRows, cols, shown: displayRows.length }) : 'Loading…'}
      actions={
        <>
          {mode === 'preview' && filterControl}
          {toggle}
        </>
      }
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
        {commentsBar}
      </div>
    </ViewerShell>
  );
}
