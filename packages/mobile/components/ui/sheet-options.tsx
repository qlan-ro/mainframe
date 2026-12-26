import { useState, type ReactNode } from 'react';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { Text } from './text';

interface Options<T> {
  items: T[];
  noun: 'models' | 'projects';
  name: (item: T) => string;
  select: (item: T) => void;
  children: (item: T, index: number, choose: () => void) => ReactNode;
}

export function SheetOptions<T>({ items, noun, name, select, children }: Options<T>) {
  const [query, setQuery] = useState('');
  const searchable = items.length > 8;
  const filter = searchable ? query.trim().toLowerCase() : '';
  const matches = filter ? items.filter((item) => name(item).toLowerCase().includes(filter)) : items;
  const first = matches[0];
  return (
    <>
      {searchable && (
        <BottomSheetTextInput
          autoFocus
          accessibilityLabel={`Search ${noun}`}
          placeholder={`Search ${noun}`}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => {
            if (first !== undefined) select(first);
          }}
          className="min-h-11 border-b-hairline border-mv-border px-4 text-mv-16 text-mv-text"
        />
      )}
      {searchable && !matches.length && (
        <Text accessibilityLiveRegion="polite" className="p-4 text-mv-15 text-mv-text-3">
          No {noun} found
        </Text>
      )}
      {matches.map((item, index) => children(item, index, () => select(item)))}
    </>
  );
}
