import { ListFilter, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
export interface FilterOption {
  value: string;
  label: string;
  count: number;
}

interface Props {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

function toggleValue(arr: string[], value: string): string[] {
  return arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
}

function summary({ selected, options }: Props) {
  return selected.map((v) => options.find((o) => o.value === v)?.label ?? v).join(', ');
}

function FilterGroup(group: Props) {
  const { label, options, selected, onChange } = group;
  const key = label.toLowerCase();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="gap-3" data-testid={'tasks-filter-' + key}>
        {label}
        <FadeLabel className="ml-auto max-w-32 text-xs text-muted-foreground">{summary(group)}</FadeLabel>
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          data-testid={'tasks-filter-options-' + key}
          className="min-w-40 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-auto"
        >
          {options.map((opt) => (
            <DropdownMenuCheckboxItem
              key={opt.value}
              data-testid={'tasks-filter-opt-' + opt.value}
              checked={selected.includes(opt.value)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onChange(toggleValue(selected, opt.value))}
            >
              <FadeLabel className="flex-1 max-w-64">{opt.label}</FadeLabel>
              {opt.count > 0 && <span className="text-xs text-muted-foreground">{opt.count}</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export function FilterMenu({ groups, clear }: { groups: Props[]; clear?: () => void }) {
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" data-testid="tasks-filter">
            <ListFilter />
            Filter
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-48">
          {groups
            .filter((g) => g.options.length)
            .map((group) => (
              <FilterGroup key={group.label} {...group} />
            ))}
          {clear && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid="tasks-filter-clear-all" onSelect={clear}>
                Clear filters
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {groups
        .filter((g) => g.selected.length)
        .map(({ label, onChange, ...rest }) => (
          <Button
            key={label}
            variant="ghost"
            className="bg-primary/10 text-primary"
            size="xs"
            data-testid={'tasks-filter-remove-' + label.toLowerCase()}
            onClick={() => onChange([])}
          >
            <FadeLabel className="max-w-60">
              {label}: {summary({ label, onChange, ...rest })}
            </FadeLabel>
            <X />
          </Button>
        ))}
    </>
  );
}
