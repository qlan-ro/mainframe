import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';

/** Row menus stay out of the way until the row is hovered, focused or open. */
export const ON_HOVER =
  'opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100';

interface Props {
  icon: LucideIcon;
  /** Says what the icon means, where it carries information. */
  iconLabel?: string;
  title: string;
  meta: ReactNode;
  muted?: boolean;
  testId: string;
  onOpen: () => void;
  menu?: ReactNode;
}

export function LibraryRow({ icon: Icon, iconLabel, title, meta, muted, testId, onOpen, menu }: Props) {
  return (
    <li className="group/row flex items-center gap-1 rounded-md pr-1 hover:bg-sidebar-accent has-data-[state=open]:bg-sidebar-accent">
      <button
        type="button"
        data-testid={testId}
        onClick={onOpen}
        className={cn(
          'flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none focus-visible:focus-line-inset',
          muted && 'text-muted-foreground',
        )}
      >
        <Icon
          className="size-4 shrink-0 text-muted-foreground"
          aria-label={iconLabel}
          aria-hidden={iconLabel ? undefined : true}
        />
        <FadeLabel className="flex-1">{title}</FadeLabel>
        <FadeLabel className="max-w-1/2 shrink-0 text-meta text-muted-foreground tabular-nums">{meta}</FadeLabel>
      </button>
      <span className="flex size-6 shrink-0 items-center justify-center">{menu}</span>
    </li>
  );
}

export function LibrarySection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="flex items-baseline gap-2 px-2 text-sm font-semibold">
        {title}
        {note && <span className="text-meta font-normal text-muted-foreground">{note}</span>}
      </h3>
      {children}
    </section>
  );
}
