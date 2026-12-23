import type { ComponentProps, ReactNode } from 'react';
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import { cn } from '@/lib/utils';

interface AccountRowProps extends Omit<ComponentProps<typeof Item>, 'title'> {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
}

/** One row of the page: a tile, a name over a line of detail, and what can be done at the end. */
export function AccountRow({ icon, title, description, children, className, ...props }: AccountRowProps) {
  return (
    <Item size="sm" className={cn('relative flex-nowrap gap-3 px-0 py-2', className)} {...props}>
      <ItemMedia variant="icon">{icon}</ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle className="w-full">
          <span className="truncate">{title}</span>
        </ItemTitle>
        {description != null && <ItemDescription className="text-meta">{description}</ItemDescription>}
      </ItemContent>
      <ItemActions className="shrink-0">{children}</ItemActions>
    </Item>
  );
}
