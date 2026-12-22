/** Which sessions the sidebar lists, and in what order. Tag picks narrow together. */
import type { SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Toggle } from '@/components/ui/toggle';
import { useSessionFilters } from '@/store/session-filters';
import type { StatusFilter } from '../filter/apply-session-filters';
import { TAG_DOT_STYLE } from '../tags/tag-colors';
import type { TagRegistry } from '../tags/use-tag-registry';
import { SESSION_SORTS, type SortMode } from '../view-model/group-sessions';

const STATUSES: readonly { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All sessions' },
  { id: 'running', label: 'Running' },
  { id: 'needs-you', label: 'Needs you' },
];
// Sessions already sit under their project, so an earlier "By project" choice reads as the default.
const SORTS = SESSION_SORTS.filter((sort) => sort.id !== 'project');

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
          <span className="max-w-40 truncate">{name}</span>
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
          {kind}
        </Toggle>
      ))}
    </div>
  );
}

export function SessionOptions(tags: TagChoices) {
  const { statusFilter, setStatusFilter, sortMode, setSortMode, clearSessionFilters } = useSessionFilters();
  const filtered = useSessionsFiltered();
  return (
    <section aria-label="Sessions">
      <div className="flex h-7 items-center justify-between pl-2">
        <h3 className="text-meta font-medium text-muted-foreground">Sessions</h3>
        {filtered && (
          <Button variant="link" size="xs" data-testid="sessions-tag-filter-clear" onClick={clearSessionFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <Pick
        label="Show"
        testId="sessions-status-filter"
        value={statusFilter}
        options={STATUSES}
        onPick={setStatusFilter}
      />
      <Pick<SortMode>
        label="Sort by"
        testId="sessions-sort"
        value={sortMode === 'project' ? 'recent' : sortMode}
        options={SORTS}
        onPick={setSortMode}
      />
      <Tags {...tags} />
    </section>
  );
}

export const useSessionsFiltered = () =>
  useSessionFilters((s) => s.statusFilter !== 'all' || s.selectedTags.size > 0 || s.selectedSynthetic.size > 0);
