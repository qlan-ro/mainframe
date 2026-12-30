import { FadeLabel } from '@/components/ui/fade-label';
import type { ComponentProps, ReactNode } from 'react';
import { EllipsisIcon } from 'lucide-react';
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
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
      <ItemMedia className="[&_svg]:size-4">{icon}</ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle className="w-full">
          <FadeLabel>{title}</FadeLabel>
        </ItemTitle>
        {description != null && <ItemDescription className="line-clamp-none text-meta">{description}</ItemDescription>}
      </ItemContent>
      <ItemActions className="shrink-0">{children}</ItemActions>
    </Item>
  );
}

/** The row's own menu, outside the column's edge and shown on hover, focus or touch. */
export function RowMenu({ testId, about, children }: { testId: string; about: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          data-testid={testId}
          aria-label={`Actions for ${about}`}
          className="absolute top-1/2 -right-6 -translate-y-1/2 text-muted-foreground opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
        >
          <EllipsisIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
