import { StateRow } from '@/features/shared/StateRow';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandList } from '@/components/ui/command';
import { InputGroupAddon } from '@/components/ui/input-group';
import { emptyText, type ParsedQuery } from './palette-modes';
import { SpotlightRowView } from './SpotlightRow';
import type { SpotlightRow } from './use-spotlight-results';

const labels = {
  session: 'Sessions',
  project: 'Projects',
  bot: 'Bots',
  conversation: 'In conversations',
  file: 'Files',
  change: 'Changed',
  command: 'Commands',
  symbol: 'Symbols',
};
const modes = [
  ['>', 'Commands'],
  ['@', 'Symbols'],
  ['#', 'Files'],
] as const;

interface Props {
  parsed: ParsedQuery;
  query: string;
  setQuery: (q: string) => void;
  rows: SpotlightRow[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  limited?: boolean;
  picker?: boolean;
  onClose: () => void;
  notice?: React.ReactNode;
}

function sections(rows: SpotlightRow[], parsed: ParsedQuery) {
  const sections: { label: string; rows: SpotlightRow[] }[] = [];
  for (const row of rows) {
    const label = parsed.mode === 'archived' ? 'Archived sessions' : labels[row.type];
    const last = sections[sections.length - 1];
    if (last?.label === label) last.rows.push(row);
    else sections.push({ label, rows: [row] });
  }
  return sections;
}

export function PaletteList({
  parsed,
  query,
  setQuery,
  rows,
  loading,
  limited,
  failed,
  retry,
  picker,
  onClose,
  notice,
}: Props) {
  const [selected, select] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const active = rows.some((row) => row.id === selected) ? selected : (rows[0]?.id ?? '');
  const change = (value: string) => {
    select('');
    setQuery(value);
  };
  const confirm = (row: SpotlightRow) => {
    onClose();
    row.run();
  };
  const empty =
    picker && !loading ? (query ? 'No matching files' : 'Type to search files') : emptyText(parsed, loading);
  return (
    <Command
      shouldFilter={false}
      value={active}
      onValueChange={select}
      data-testid={picker ? 'file-picker-dialog' : 'search-palette'}
    >
      <CommandInput
        ref={input}
        autoFocus
        data-testid={picker ? 'file-picker-input' : 'search-palette-input'}
        value={query}
        onValueChange={change}
        placeholder={parsed.placeholder}
      >
        {parsed.chip && (
          <InputGroupAddon>
            <span data-testid="search-palette-mode-chip" className="text-meta text-accent-ink">
              {parsed.chip}
            </span>
          </InputGroupAddon>
        )}
      </CommandInput>
      <Results {...{ limited, notice, loading, empty, rows, parsed, confirm, failed, retry }} />
      <Footer
        parsed={parsed}
        onClose={onClose}
        switchMode={(value) => {
          change(value);
          input.current?.focus();
        }}
      />
    </Command>
  );
}

function Results({
  limited,
  notice,
  loading,
  empty,
  rows,
  parsed,
  confirm,
  failed,
  retry,
}: Pick<Props, 'limited' | 'notice' | 'loading' | 'rows' | 'parsed' | 'failed' | 'retry'> & {
  empty: string;
  confirm: (row: SpotlightRow) => void;
}) {
  return (
    <CommandList className="max-h-[50vh]">
      {!notice && !(failed && !loading) && (
        <CommandEmpty data-testid={loading ? 'search-palette-loading' : 'search-palette-empty'}>{empty}</CommandEmpty>
      )}
      {sections(rows, parsed).map(({ label, rows: group }) => (
        <CommandGroup key={group[0]!.id} heading={label}>
          {group.map((row) => (
            <SpotlightRowView key={row.id} row={row} onSelect={confirm} />
          ))}
        </CommandGroup>
      ))}
      {failed && !loading && (
        <div className="px-3">
          <StateRow
            state="failed"
            message={rows.length > 0 ? 'Couldn’t search all files' : 'Couldn’t search'}
            reason="The worker didn’t answer"
            onRetry={retry}
            testId="search-palette-retry"
          />
        </div>
      )}
      {limited && (
        <p role="status" className="px-3 py-2 text-meta text-muted-foreground">
          Showing 100 sessions. Narrow your search to see others.
        </p>
      )}
      {notice}
    </CommandList>
  );
}
function Footer({
  parsed,
  onClose,
  switchMode,
}: Pick<Props, 'parsed' | 'onClose'> & { switchMode: (value: string) => void }) {
  return (
    <div data-testid="search-palette-footer" className="flex items-center gap-1 border-t px-2 py-1">
      {parsed.mode !== 'archived' &&
        modes.map(([prefix, label]) => (
          <Button
            key={prefix}
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={() => {
              switchMode(prefix + parsed.term);
            }}
          >
            <kbd>{prefix}</kbd>
            {label}
          </Button>
        ))}
      <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={onClose}>
        Close
      </Button>
    </div>
  );
}
