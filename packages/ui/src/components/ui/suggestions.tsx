import { useId, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { SectionHeader } from '@/components/ui/section-header';

interface Options<T> {
  items: readonly T[];
  idOf: (item: T) => string;
  pick: (item: T) => void;
}

/**
 * Suggestions for a text field, shown over what is below it. Nothing is chosen until an arrow key highlights a row,
 * so Enter still sends what was typed. Call `typed` when the text changes and spread `inputProps` on the field.
 */
export function useSuggestions<T>({ items, idOf, pick }: Options<T>) {
  const listId = useId();
  const [wanted, want] = useState(false);
  const [highlighted, highlight] = useState<string>();
  const open = wanted && items.length > 0;
  const index = open ? items.findIndex((item) => idOf(item) === highlighted) : -1;
  const optionId = (item: T) => `${listId}-${idOf(item)}`;
  function show(next: boolean) {
    want(next);
    highlight(undefined);
  }
  function choose(item: T) {
    show(false);
    pick(item);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!items.length || event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1));
      want(true);
      highlight(next < 0 ? undefined : idOf(items[next]!));
    }
    if (event.key === 'Enter' && index >= 0) {
      event.preventDefault();
      choose(items[index]!);
    }
  }
  const inputProps = {
    role: 'combobox',
    autoComplete: 'off',
    'aria-autocomplete': 'list',
    'aria-haspopup': 'listbox',
    'aria-expanded': open,
    'aria-controls': open ? listId : undefined,
    'aria-activedescendant': index >= 0 ? optionId(items[index]!) : undefined,
    onKeyDown,
  } as const;
  return {
    typed: () => show(true),
    inputProps,
    list: { items, open, index, listId, optionId, choose, close: () => show(false) },
  };
}

interface Props<T> {
  list: ReturnType<typeof useSuggestions<T>>['list'];
  label: string;
  heading?: string;
  testIdOf: (item: T, index: number) => string;
  row: (item: T) => ReactNode;
  /** What the list hangs under and is as wide as. */
  children: ReactElement;
}

export function Suggestions<T>({ list, label, heading, testIdOf, row, children }: Props<T>) {
  const { items, open, index, listId, optionId, choose, close } = list;
  return (
    <Popover open={open} onOpenChange={(next) => !next && close()}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-(--radix-popover-trigger-width) gap-0 p-1"
        // The caret never leaves the field the list serves.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          const field = (event.target as Element | null)?.closest('[role=combobox]');
          if (field?.getAttribute('aria-controls') === listId) event.preventDefault();
        }}
      >
        {heading && <SectionHeader>{heading}</SectionHeader>}
        <div role="listbox" id={listId} aria-label={label} className="@container/suggestions">
          {items.map((item, i) => (
            <div
              key={optionId(item)}
              role="option"
              tabIndex={-1}
              id={optionId(item)}
              aria-selected={i === index}
              data-testid={testIdOf(item, i)}
              className="flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 py-1 text-body hover:bg-muted aria-selected:bg-muted"
              onClick={() => choose(item)}
            >
              {row(item)}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
