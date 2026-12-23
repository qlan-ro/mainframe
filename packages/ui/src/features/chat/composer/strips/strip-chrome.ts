/** The drawer tucked behind the card's top edge (K2): same surface, 12px in, its bottom 17px under the card. */
export const TOP_STRIP =
  'relative z-0 mx-3 -mb-[17px] flex shrink-0 items-center rounded-t-tile bg-card px-1 pt-1 pb-[21px] shadow-card';

export const BOTTOM_STRIP_BUTTON =
  'inline-flex h-6 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-small whitespace-nowrap text-ink-secondary hover:bg-sidebar-accent focus-visible:focus-line';

/** The list's columns: icon, title, action and status, which every row takes over as a subgrid. */
export const STRIP_COLUMNS = 'grid min-w-0 auto-rows-min grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-2';
export const STRIP_ROW = 'min-h-7 min-w-0 items-center rounded-md pr-0.5 pl-2 text-small text-ink-secondary';
export const STRIP_ACTION = 'h-6 shrink-0 rounded-sm px-[7px] text-meta/[1.45] hover:bg-sidebar-accent';
