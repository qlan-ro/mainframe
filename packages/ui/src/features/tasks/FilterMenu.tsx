import { Settings2Icon, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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
      <DropdownMenuSubTrigger className="gap-3 [&>svg:last-child]:ml-0" data-testid={'tasks-filter-' + key}>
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

const ACTIVE =
  'bg-primary/10 text-accent-ink hover:bg-primary/15 hover:text-accent-ink aria-expanded:bg-primary/15 aria-expanded:text-accent-ink';

export function FilterMenu({ groups, clear }: { groups: Props[]; clear?: () => void }) {
  const chosen = groups.filter((g) => g.selected.length);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            data-testid="tasks-filter"
            className={chosen.length ? cn('border-transparent', ACTIVE) : undefined}
          >
            <Settings2Icon />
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
      {chosen.map((group) => (
        <Button
          key={group.label}
          variant="ghost"
          className={cn('font-normal', ACTIVE)}
          data-testid={'tasks-filter-remove-' + group.label.toLowerCase()}
          onClick={() => group.onChange([])}
        >
          <FadeLabel className="max-w-60">
            {group.label}: <span className="font-medium">{summary(group)}</span>
          </FadeLabel>
          <X />
        </Button>
      ))}
    </>
  );
}
