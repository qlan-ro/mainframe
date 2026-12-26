import { ListFilter, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuLabel,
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

export function FilterMenu({ groups }: { groups: Props[] }) {
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" data-testid="tasks-filter">
            <ListFilter />
            Filter
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-auto">
          {groups
            .filter((g) => g.options.length)
            .map(({ label, options, selected, onChange }) => (
              <DropdownMenuGroup key={label} data-testid={'tasks-filter-' + label.toLowerCase()}>
                <DropdownMenuLabel>{label}</DropdownMenuLabel>
                {options.map((opt) => (
                  <DropdownMenuCheckboxItem
                    key={opt.value}
                    data-testid={'tasks-filter-opt-' + opt.value}
                    checked={selected.includes(opt.value)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={() => onChange(toggleValue(selected, opt.value))}
                  >
                    <span className="flex-1 max-w-64 truncate">{opt.label}</span>
                    {opt.count > 0 && <span className="text-xs text-muted-foreground">{opt.count}</span>}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {groups
        .filter((g) => g.selected.length)
        .map(({ label, options, selected, onChange }) => (
          <Button
            key={label}
            variant="ghost"
            size="xs"
            data-testid={'tasks-filter-remove-' + label.toLowerCase()}
            onClick={() => onChange([])}
          >
            <span className="truncate max-w-60">
              {label}: {selected.map((v) => options.find((o) => o.value === v)?.label ?? v).join(', ')}
            </span>
            <X />
          </Button>
        ))}
    </>
  );
}
