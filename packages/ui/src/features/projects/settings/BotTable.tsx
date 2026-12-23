import type { ReactNode } from 'react';
import { BotIcon, BrainIcon, InfoIcon, PencilIcon, UsersIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Skeleton } from '@/components/ui/skeleton';
import { ProviderDot } from '../../shared/ProviderDot';
import type { BotRow } from './bot-rows';

const LANES = '@2xl/bots:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_7rem_3.5rem]';
const ICONS = { coordinator: BrainIcon, private: BotIcon, shared: UsersIcon };
const HEADERS = ['Bot', 'Model', 'Runs on', 'Who can use it'];

/** Two lines in its lane, or part of the line under the name when the page is narrow. */
function Cell({ label, first, second }: { label: string; first: ReactNode; second?: ReactNode }) {
  return (
    <div role="cell" className="flex min-w-0 items-baseline gap-x-1 text-xs @2xl/bots:flex-col">
      <span className="sr-only @2xl/bots:hidden">{label}: </span>
      <span className="max-w-full truncate text-ink-secondary @2xl/bots:text-sm">{first}</span>
      {second && (
        <span className="flex max-w-full min-w-0 items-center gap-1 text-muted-foreground">
          <span className="@2xl/bots:hidden">·</span>
          {second}
        </span>
      )}
    </div>
  );
}

function ModelCell({ row }: { row: BotRow }) {
  if (row.state === 'loading' && !row.bot) return <Cell label="Model" first={<Skeleton className="h-3 w-16" />} />;
  if (row.kind !== 'shared' && !row.bot) return <Cell label="Model" first="Unknown" />;
  return (
    <Cell
      label="Model"
      first={row.model}
      second={
        <span className="flex min-w-0 items-center gap-1.5">
          {row.provider && <ProviderDot adapterId={row.provider} />}
          <span className="truncate">{row.providerName}</span>
        </span>
      }
    />
  );
}

const WORKER_STATE: Partial<Record<BotRow['state'], ReactNode>> = {
  offline: <span className="text-fail">Offline</span>,
  missing: 'No longer there',
  retired: 'Worker removed',
};

function RowActions({
  row,
  owner,
  edit,
  menu,
}: Pick<BotTableProps, 'owner' | 'edit'> & { row: BotRow; menu?: ReactNode }) {
  const readOnly = row.kind === 'shared' && !owner;
  const reason = row.state === 'missing' ? `${row.name} is no longer on ${row.worker}.` : row.blocked;
  const label = readOnly ? `About ${row.name}` : `Edit ${row.name}`;
  return (
    <div role="cell" className="relative col-start-2 row-start-1 -mr-2 flex justify-end @2xl/bots:col-start-5">
      {menu}
      <Hint label={reason ?? label}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={reason ? `${label}. ${reason}` : label}
          aria-disabled={!!reason || undefined}
          data-testid={`bot-edit-open-${row.id}`}
          className="-my-1.5 text-muted-foreground aria-disabled:opacity-50"
          onClick={() => !reason && edit(row)}
        >
          {readOnly ? <InfoIcon /> : <PencilIcon />}
        </Button>
      </Hint>
    </div>
  );
}

interface BotTableProps {
  rows: BotRow[];
  /** This person owns the shared project, so they edit its shared bots too. */
  owner: boolean;
  open: (row: BotRow) => void;
  edit: (row: BotRow) => void;
  menu: (row: BotRow) => ReactNode;
}

function Row({ row, owner, open, edit, menu }: Omit<BotTableProps, 'rows'> & { row: BotRow }) {
  const Icon = ICONS[row.kind];
  return (
    <div
      role="row"
      data-testid={`bot-row-${row.id}`}
      className={cn(
        'group/row relative isolate grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 border-b border-border py-2.5 before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md last:border-b-0 hover:before:bg-sidebar-accent',
        LANES,
      )}
    >
      <div role="cell" className="flex min-w-0 items-start gap-2.5">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <button
            type="button"
            data-testid={`bot-open-${row.id}`}
            className="line-clamp-2 text-left text-sm font-medium break-words outline-none after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-md focus-visible:after:focus-line-inset"
            onClick={() => open(row)}
          >
            {row.name}
          </button>
          {row.about && <p className="truncate text-xs text-muted-foreground">{row.about}</p>}
        </div>
      </div>
      <div role="presentation" className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 pl-6.5 @2xl/bots:contents">
        <ModelCell row={row} />
        <Cell label="Runs on" first={row.worker} second={WORKER_STATE[row.state]} />
        <Cell label="Who can use it" first={row.audience} second={row.everywhere ? 'In all projects' : undefined} />
      </div>
      <RowActions row={row} owner={owner} edit={edit} menu={menu(row)} />
    </div>
  );
}

/** Every bot in the project with its model, worker and audience. A row opens the bot's chat. */
export function BotTable({ rows, ...actions }: BotTableProps) {
  return (
    <div className="@container/bots">
      <div role="table" aria-label="Bots">
        <div
          role="row"
          className={cn(
            'hidden gap-x-4 border-b border-border pb-2 text-xs text-muted-foreground @2xl/bots:grid',
            LANES,
          )}
        >
          {HEADERS.map((header) => (
            <span key={header} role="columnheader">
              {header}
            </span>
          ))}
          <span role="columnheader">
            <span className="sr-only">Actions</span>
          </span>
        </div>
        {rows.map((row) => (
          <Row key={row.key} row={row} {...actions} />
        ))}
      </div>
    </div>
  );
}
