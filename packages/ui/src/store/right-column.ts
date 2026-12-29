/** store/right-column.ts — the window's right column: Session or Files, one at a time. In store/ because file intents open it. */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedScopedStorage } from '@/lib/guarded-storage';
import { useUiPrefs } from './ui-prefs';

export type ColumnSide = 'session' | 'files';

interface RightColumnState {
  /** The side used last. The only part that outlives a restart. */
  side: ColumnSide;
  /** Whether it stands in its own place wherever the window has room for it. */
  open: boolean;
  /** Slid over the window's edge for a moment, where it has no place of its own. */
  floating: boolean;
  /** Measured by the column. */
  fits: boolean;
  /** What the window has to show in it now. */
  sides: readonly ColumnSide[];
  /** Asked for before the window has it: Files, while the workspace it stands beside opens. */
  asked: boolean;
  /** Activity still has to be brought into view. */
  activityRequested: boolean;
  measure: (fits: boolean) => void;
  offer: (sides: readonly ColumnSide[]) => void;
  show: (side?: ColumnSide) => void;
  hide: () => void;
  /** Sends a floating column away. One in its own place stays. */
  dismiss: () => void;
  toggle: (side?: ColumnSide) => void;
  revealActivity: () => void;
  activityRevealed: () => void;
}

type Shown = Pick<RightColumnState, 'side' | 'open' | 'floating' | 'fits' | 'sides'>;

/** The side on screen, or null while the column is away. */
export function shownSide({ side, open, floating, fits, sides }: Shown): ColumnSide | null {
  if (!(fits ? open : floating)) return null;
  return sides.includes(side) ? side : (sides[0] ?? null);
}

export const useRightColumn = create<RightColumnState>()(
  persist(
    (set, get) => ({
      side: 'session',
      open: true,
      floating: false,
      fits: false,
      sides: [],
      asked: false,
      activityRequested: false,

      measure: (fits) => {
        if (get().fits !== fits) set(({ asked }) => ({ fits, floating: !fits && asked }));
      },
      offer: (sides) => {
        if (get().sides.join() !== sides.join()) set({ sides, asked: false });
      },
      show: (side = get().side) =>
        set(({ fits, sides }) => ({
          side,
          asked: !sides.includes(side),
          ...(fits ? { open: true } : { floating: true }),
        })),
      hide: () => set(({ fits }) => ({ asked: false, ...(fits ? { open: false } : { floating: false }) })),
      dismiss: () => {
        if (get().floating || get().asked) set({ floating: false, asked: false });
      },
      toggle: (side) => {
        const shown = shownSide(get());
        if (shown && (!side || side === shown)) get().hide();
        else get().show(side);
      },
      revealActivity: () => {
        // The viewer may have turned the section off; a panel without it shows nothing they asked for.
        useUiPrefs.getState().setSessionPanelSectionShown('activity', true);
        get().show('session');
        set({ activityRequested: true });
      },
      activityRevealed: () => set({ activityRequested: false }),
    }),
    {
      name: 'mf:right-column',
      version: 1,
      storage: guardedScopedStorage(),
      partialize: ({ side }) => ({ side }),
    },
  ),
);
