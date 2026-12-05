import { createContext, useContext } from 'react';
import type { View } from 'react-native';

/**
 * The transcript item the active find hit is in. A turn can hold hundreds of items in one row, so the row
 * alone cannot say where the hit is: the block that shows the item tints itself, and — while the list is
 * scrolling to the hit — reports where it sits so the list can centre that block.
 */
export interface FindTarget {
  /** The item holding the active hit; its block is tinted. */
  highlightItemId: string | undefined;
  /** Set while a request to scroll to an item is open; one `seq` per request. */
  locating: { itemId: string; seq: number } | undefined;
  /** The row and block that show the item are laid out: scroll so the block is centred. */
  onLocated: (row: View, block: View) => void;
}

const FindTargetContext = createContext<FindTarget | undefined>(undefined);
export const FindTargetProvider = FindTargetContext.Provider;
export const useFindTarget = () => useContext(FindTargetContext);
