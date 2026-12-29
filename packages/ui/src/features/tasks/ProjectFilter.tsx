import { ChevronDown, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';

export interface ProjectOption {
  value: string;
  label: string;
  /** Its open tasks. */
  count: number;
}

interface Props {
  options: ProjectOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
  onClear: () => void;
}

const ACTIVE =
  'bg-primary/10 text-accent-ink hover:bg-primary/15 hover:text-accent-ink aria-expanded:bg-primary/15 aria-expanded:text-accent-ink';

export function ProjectFilter({ options, selected, onChange, onClear }: Props) {
  const names = selected.map((id) => options.find((o) => o.value === id)?.label ?? id).join(', ');
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);
  return (
    <>
      <DropdownMenu>
        <Hint label={names || 'Show the tasks of some projects only'}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              data-testid="tasks-filter-project"
              aria-label={names ? `Project: ${names}` : 'Project'}
              className={cn('px-2.5', names && ACTIVE)}
            >
              Project
              {names && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-card px-1 text-xs text-foreground tabular-nums">
                  {selected.length}
                </span>
              )}
              <ChevronDown className={cn(!names && 'text-muted-foreground')} />
            </Button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent
          align="start"
          data-testid="tasks-filter-options-project"
          className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 overflow-auto"
        >
          {options.map((opt) => (
            <DropdownMenuCheckboxItem
              key={opt.value}
              data-testid={'tasks-filter-opt-' + opt.value}
              checked={selected.includes(opt.value)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => toggle(opt.value)}
            >
              <FadeLabel className="flex-1 max-w-64">{opt.label}</FadeLabel>
              {opt.count > 0 && <span className="text-xs text-muted-foreground">{opt.count}</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {names && (
        <Hint label="Clear projects and search">
          <Button
            variant="ghost"
            data-testid="tasks-filter-clear-all"
            className="px-2 text-accent-ink hover:text-accent-ink"
            onClick={onClear}
          >
            <X />
            <span className="@max-[52rem]/view-header:sr-only">Clear</span>
          </Button>
        </Hint>
      )}
    </>
  );
}
