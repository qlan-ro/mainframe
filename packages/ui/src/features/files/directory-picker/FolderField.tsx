import type { KeyboardEvent, Ref } from 'react';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { useEscapeFirst } from './use-escape-first';

/** What is typed is a place on the disk, not a part of a name. */
export const isPath = (text: string) => /^\s*(~(\/|$)|\/)/.test(text);

interface Props {
  ref: Ref<HTMLInputElement>;
  text: string;
  placeholder: string;
  type: (text: string) => void;
  listId: string;
  activeId?: string;
  /** Moves the highlighted row by this many. */
  move: (by: 1 | -1) => void;
  choose: () => void;
  enter: () => void;
  back: () => void;
  open: (path: string) => void;
}

export function FolderField({ ref, text, placeholder, type, listId, activeId, ...act }: Props) {
  useEscapeFirst(text !== '', () => type(''));
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const atEnd = event.currentTarget.selectionStart === text.length;
    const run = {
      ArrowDown: () => act.move(1),
      ArrowUp: () => act.move(-1),
      ArrowRight: atEnd && !isPath(text) ? act.enter : undefined,
      ArrowLeft: text ? undefined : act.back,
      Enter: isPath(text) ? () => act.open(text) : act.choose,
    }[event.key];
    if (!run) return;
    event.preventDefault();
    run();
  }
  return (
    <MenuSearchField className="mx-2 my-2 h-8 w-auto">
      <MenuSearchInput
        ref={ref}
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-autocomplete="list"
        aria-label={placeholder.replace('…', '')}
        data-testid="directory-picker-search"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={text}
        onChange={(e) => type(e.target.value)}
        onBlur={() => isPath(text) && act.open(text)}
        onKeyDown={onKeyDown}
      />
    </MenuSearchField>
  );
}
