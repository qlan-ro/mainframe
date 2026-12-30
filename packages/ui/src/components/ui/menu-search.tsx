import { Command as CommandPrimitive } from 'cmdk';
import { SearchIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group';

const INPUT =
  'h-full min-w-0 flex-1 bg-transparent px-1.5 text-body text-foreground outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50';

/** The frame of a search field in a menu, popover or palette. It wears the focus line for its input. */
export function MenuSearchField({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <InputGroup
      className={cn(
        'h-7.5 shrink-0 rounded-md border-0 bg-chrome-chip shadow-none focus-within:focus-line-inset dark:bg-chrome-chip',
        className,
      )}
      {...props}
    >
      <InputGroupAddon>
        <SearchIcon className="size-3.5" aria-hidden />
      </InputGroupAddon>
      {children}
    </InputGroup>
  );
}

const STRIP = 'flex h-[43px] shrink-0 items-center gap-2 border-b border-border px-3.5';

/** The line every small window above the message box opens with: its name, or its first choice. */
export function MenuStrip({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn(STRIP, 'text-body font-semibold text-foreground', className)} {...props} />;
}

/** The same line holding the window's search. The line under it turns blue while the field has the focus. */
export function MenuSearchStrip({ children }: { children: React.ReactNode }) {
  return (
    <label className={cn(STRIP, 'gap-1 focus-within:border-focus focus-within:shadow-[0_1px_0_var(--focus)]')}>
      <SearchIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      {children}
    </label>
  );
}

/** The input of a search field in a menu that is not a cmdk list. */
export function MenuSearchInput({ className, ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="menu-search-input" className={cn(INPUT, className)} {...props} />;
}

/** The input of a search field over a cmdk list. */
export function CommandSearchInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return <CommandPrimitive.Input data-slot="command-input" className={cn(INPUT, className)} {...props} />;
}

export function MenuSearch(props: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <MenuSearchField className="h-7 w-auto">
      <CommandSearchInput {...props} />
    </MenuSearchField>
  );
}
