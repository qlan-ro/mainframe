import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Project, SyntheticTag } from '@qlan-ro/mainframe-types';
import type { StatusFilter } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import { hasSynthetic, tagsInUse } from '@qlan-ro/mainframe-client-core/sessions/filter/tags-in-use';
import { SESSION_SORTS, type SortMode } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import type { SessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { FilterPills } from '../FilterPills';

import { Sheet, SheetTitle } from '../ui/sheet';
import { Text } from '../ui/text';

export interface SessionListControlProps {
  projects: Project[];
  scope: ReadonlySet<string>;
  items: SessionItem[];
  sort: SortMode;
  setSort: (value: SortMode) => void;
  status: StatusFilter;
  setStatus: (value: StatusFilter) => void;
  tags: Set<string>;
  setTags: (value: Set<string>) => void;
  synthetic: Set<SyntheticTag>;
  setSynthetic: (value: Set<SyntheticTag>) => void;
}

const statuses = [
  { id: 'all', label: 'All statuses' },
  { id: 'needs-you', label: 'Needs you' },
  { id: 'running', label: 'Running' },
] as const;
const syntheticOptions = [
  { id: 'has-pr', label: 'Has PR' },
  { id: 'has-worktree', label: 'Has worktree' },
] as const;

function toggle<T>(values: Set<T>, value: T): Set<T> {
  const next = new Set(values);
  if (!next.delete(value)) next.add(value);
  return next;
}

export function SessionListControls({
  projects,
  items,
  scope,
  onScope,
  sort,
  setSort,
  status,
  setStatus,
  tags,
  setTags,
  synthetic,
  setSynthetic,
}: SessionListControlProps & { onScope: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const tagOptions = [...new Set([...tagsInUse(items, scope), ...tags])];
  const availableSynthetic = syntheticOptions.filter(({ id }) => synthetic.has(id) || hasSynthetic(items, id));
  return (
    <View className="flex-row items-center pt-2">
      <View className="min-w-0 flex-1">
        <FilterPills
          options={[{ id: '', label: 'All projects' }, ...projects.map(({ id, name }) => ({ id, label: name }))]}
          active={scope.size ? scope : ''}
          onSelect={onScope}
          scrollable
          testID="session-scope"
        />
      </View>
      <Pressable accessibilityRole="button" className="mr-4 justify-center px-2 py-3" onPress={() => setOpen(true)}>
        <Text className="text-mv-text-2">Filters</Text>
      </Pressable>
      <Sheet visible={open} onClose={close} header={<SheetTitle title="Sort and filters" onClose={close} />} scroll>
        <SessionFilterOptions
          {...{
            sort,
            setSort,
            status,
            setStatus,
            tags,
            setTags,
            synthetic,
            setSynthetic,
            tagOptions,
            availableSynthetic,
          }}
        />
      </Sheet>
    </View>
  );
}

type FilterOptionsProps = Omit<SessionListControlProps, 'projects' | 'scope' | 'items'> & {
  tagOptions: string[];
  availableSynthetic: readonly (typeof syntheticOptions)[number][];
};

function SessionFilterOptions({
  sort,
  setSort,
  status,
  setStatus,
  tags,
  setTags,
  synthetic,
  setSynthetic,
  tagOptions,
  availableSynthetic,
}: FilterOptionsProps) {
  return (
    <View className="gap-2">
      <FilterPills
        options={SESSION_SORTS}
        active={sort}
        onSelect={(value) => setSort(value as SortMode)}
        scrollable
        testID="session-sort"
      />
      <FilterPills
        options={statuses}
        active={status}
        onSelect={(value) => setStatus(value as StatusFilter)}
        scrollable
        testID="session-status"
      />
      {tagOptions.length > 0 && (
        <FilterPills
          filters={tagOptions}
          active={tags}
          onSelect={(value) => setTags(toggle(tags, value))}
          scrollable
          testID="session-tags"
        />
      )}
      {availableSynthetic.length > 0 && (
        <FilterPills
          options={availableSynthetic}
          active={synthetic}
          onSelect={(value) => setSynthetic(toggle(synthetic, value as SyntheticTag))}
          scrollable
          testID="session-synthetic"
        />
      )}
    </View>
  );
}
