import { useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Hint } from '@/components/ui/hint';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ActionCatalogEntry, AutomationStep } from '../contract';
import { gap } from './issue-focus';
import { ADD_STEP_GROUPS, VERB_META } from './verb-meta';

export interface AddStepMenuProps {
  catalog: ActionCatalogEntry[];
  onAdd: (kind: AutomationStep['kind']) => void;
  onAddAction: (actionId: string) => void;
  /** The block around this menu has no step yet and needs one. */
  missing?: boolean;
  above?: boolean;
  onClose?: () => void;
  testId: string;
}

function useMenu({ above, onClose, catalog, onAdd, onAddAction }: AddStepMenuProps) {
  const [open, setOpen] = useState(!!above);
  const [query, setQuery] = useState('');
  const filtered = catalog.filter((a) => a.title.toLowerCase().includes(query.trim().toLowerCase()));

  function pick(kind: AutomationStep['kind']) {
    onAdd(kind);
    setOpen(false);
    onClose?.();
    setQuery('');
  }

  function pickAction(actionId: string) {
    onAddAction(actionId);
    setOpen(false);
    onClose?.();
    setQuery('');
  }

  return { open, setOpen, query, setQuery, filtered, pick, pickAction };
}
type Menu = ReturnType<typeof useMenu> & { testId: string };
function Verbs({ testId, pick }: Menu) {
  return (
    <>
      {' '}
      {ADD_STEP_GROUPS.map((group) => (
        <div key={group.label} className="mb-1">
          <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{group.label}</div>
          {group.kinds.map((kind) => {
            const meta = VERB_META[kind];
            const Icon = meta.icon;
            return (
              <button
                key={kind}
                type="button"
                data-testid={`${testId}-verb-${kind}`}
                onClick={() => pick(kind)}
                className="flex w-full items-start gap-2.5 rounded-md p-2 text-left hover:bg-accent"
              >
                <span
                  className={cn('flex size-[26px] shrink-0 items-center justify-center rounded-md', meta.tintClass)}
                >
                  <Icon size={14} className={meta.iconClass} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-foreground">{meta.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{meta.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </>
  );
}
function Actions({ testId, query, setQuery, filtered, pickAction }: Menu) {
  return (
    <div className="mt-1 border-t border-border pt-1.5">
      <MenuSearchField className="mb-1">
        <MenuSearchInput
          data-testid={`${testId}-search`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search actions…"
        />
      </MenuSearchField>
      {filtered.map((action) => (
        <button
          key={action.id}
          type="button"
          data-testid={`${testId}-action-${action.id}`}
          onClick={() => pickAction(action.id)}
          className="flex w-full items-center gap-2.5 rounded-md p-2 text-left hover:bg-accent"
        >
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">{action.title}</span>
          <span className="text-xs text-muted-foreground">{action.group}</span>
        </button>
      ))}
      {filtered.length === 0 && (
        <div className="px-2 py-2 text-xs text-muted-foreground">No actions match “{query}”.</div>
      )}
    </div>
  );
}
export function AddStepMenu(props: AddStepMenuProps) {
  const { catalog, testId, onClose, missing = false } = props;
  const menu = useMenu(props);
  const { open, setOpen } = menu;
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) onClose?.();
      }}
    >
      <Hint label="Add a step">
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid={testId}
            {...gap(missing)}
            className="inline-flex h-[30px] items-center gap-1.5 self-start rounded-md border border-dashed border-input px-3 text-xs font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus size={12} aria-hidden />
            Add step
          </button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent
        onCloseAutoFocus={(e) => e.preventDefault()}
        data-testid={`${testId}-menu`}
        align="start"
        className="max-h-96 w-72 overflow-y-auto p-1.5"
      >
        <Verbs {...menu} testId={testId} />
        {catalog.length > 0 && <Actions {...menu} testId={testId} />}
      </PopoverContent>
    </Popover>
  );
}
