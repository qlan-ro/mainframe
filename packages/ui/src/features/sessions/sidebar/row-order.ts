/** ⌘1 to ⌘9 open the first nine chats the sidebar lists, top to bottom. */
import { useEffect } from 'react';
import { create } from 'zustand';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import type { ChatRow } from '../../projects/project-tree';

const REACH = 9;
const useRowOrder = create<{ keys: readonly string[] }>(() => ({ keys: [] }));
const always = () => true;

export function useRowShortcuts(rows: readonly ChatRow[], open: (row: ChatRow) => void): void {
  useEffect(() => {
    useRowOrder.setState({ keys: rows.slice(0, REACH).map((row) => row.key) });
    return () => useRowOrder.setState({ keys: [] });
  }, [rows]);
  useShortcutAction(
    'sessions.tab-by-index',
    (index) => {
      const row = index < REACH ? rows[index] : undefined;
      if (row) open(row);
    },
    always,
  );
}

/** The number that opens this row, while the modifier is held. */
export function useRowHint(key: string): number | null {
  const revealed = useIndexHintsStore((s) => s.revealed);
  const at = useRowOrder((s) => s.keys.indexOf(key));
  return revealed && at >= 0 ? at + 1 : null;
}
