/** Which sessions the sidebar lists, and in what order. Tag picks narrow together. */
import { SectionHeader } from '@/components/ui/section-header';
import { FadeLabel } from '@/components/ui/fade-label';
import type { SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Toggle } from '@/components/ui/toggle';
import { useSessionFilters } from '@/store/session-filters';
import { filterNames, statuses, syntheticLabels, type statusCounts } from '../filter/sidebar-filters';
import { TAG_DOT_STYLE } from '../tags/tag-colors';
import type { TagRegistry } from '../tags/use-tag-registry';
const groups = [
  { id: 'project', label: 'Project' },
  { id: 'status', label: 'Status' },
  { id: 'day', label: 'Day' },
] as const;

interface PickProps<T extends string> {
  label: string;
  testId: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onPick: (value: T) => void;
}

function Pick<T extends string>({ label, testId, value, options, onPick }: PickProps<T>) {
  return (
    <div className="flex h-8 items-center justify-between gap-2 pl-2">
      <span className="text-body">{label}</span>
      <Select value={value} onValueChange={(next) => onPick(next as T)}>
        <SelectTrigger
          size="sm"
          aria-label={label}
          data-testid={testId}
          className="border-transparent text-body text-muted-foreground shadow-none data-[size=sm]:h-7"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id} data-testid={`${testId}-${option.id}`}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export interface TagChoices {
  /** Tag names some listed session carries. */
  names: string[];
  synthetic: (typeof SYNTHETIC_TAGS)[number][];
  registry: TagRegistry;
  counts?: ReturnType<typeof statusCounts>;
}

const chip = 'h-6 gap-1.5 border px-2 text-meta font-normal data-[state=on]:border-primary';

function Tags({ names, synthetic, registry }: TagChoices) {
  const { selectedTags, selectedSynthetic, toggleTag, toggleSynthetic } = useSessionFilters();
  if (names.length + synthetic.length === 0) return null;
  return (
    <div role="group" aria-label="Tags" className="flex max-h-28 flex-wrap gap-1 overflow-y-auto px-2 pt-1 pb-2">
      {names.map((name) => (
        <Toggle
          key={name}
          className={chip}
          pressed={selectedTags.has(name)}
          data-testid={`sessions-tag-filter-${name}`}
          onPressedChange={() => toggleTag(name)}
        >
          {/* Inline style, not a utility: the tag palette is user-assigned, so it has no token to name. */}
          <span className="size-2 shrink-0 rounded-full" style={TAG_DOT_STYLE(registry.colorOf(name))} />
          <FadeLabel className="max-w-40">{name}</FadeLabel>
        </Toggle>
      ))}
      {synthetic.map((kind) => (
        <Toggle
          key={kind}
          className={chip}
          pressed={selectedSynthetic.has(kind)}
          data-testid={`sessions-tag-filter-synthetic-${kind}`}
          onPressedChange={() => toggleSynthetic(kind)}
        >
          {syntheticLabels[kind]}
        </Toggle>
      ))}
    </div>
  );
}

export function SessionOptions(tags: TagChoices) {
  const { statuses: selected, toggleStatus, groupBy, setGroupBy, clearSessionFilters } = useSessionFilters();
  const filtered = useSessionsFiltered();
  return (
    <section aria-label="Sessions">
      <SectionHeader
        className="h-7 py-0 pr-0"
        trailing={
          filtered && (
            <Button variant="ghost" size="xs" data-testid="sessions-tag-filter-clear" onClick={clearSessionFilters}>
              Clear filters
            </Button>
          )
        }
      >
        Sessions
      </SectionHeader>
      <div role="group" aria-label="Status" className="flex flex-wrap gap-1 px-2 py-1">
        {statuses.map(({ id, label }) => (
          <Toggle
            key={id}
            className={chip}
            pressed={selected.has(id)}
            data-testid={`sessions-status-filter-${id}`}
            onPressedChange={() => toggleStatus(id)}
          >
            {label}
            <span className="text-muted-foreground tabular-nums">{tags.counts?.[id] ?? 0}</span>
          </Toggle>
        ))}
      </div>
      <Pick label="Group by" testId="sessions-group" value={groupBy} options={groups} onPick={setGroupBy} />
      <Tags {...tags} />
    </section>
  );
}

export const useSessionsFiltered = () => useSessionFilters((s) => filterNames(s).length > 0);
