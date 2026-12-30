import { errorMessage } from '@/lib/error-message';
import type { KeyboardEvent } from 'react';
import { BookmarkX } from 'lucide-react';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useBookmarks, type TurnBookmark } from '@/features/turn-bookmarks/use-bookmarks';
import { mfToast } from '@/lib/toast';
import { PanelRow, PanelSection } from './PanelSection';
import { jumpToActivitySource } from './activity-source';
import { useRightColumn } from '@/store/right-column';

const clock = (time: string | number) => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** What takes the focus when a row goes: the next one, the one before it, or the column's button. */
const neighbour = (row: HTMLElement) =>
  [row.nextElementSibling, row.previousElementSibling].find((el) => el instanceof HTMLButtonElement) ??
  document.querySelector<HTMLElement>('[data-right-column-toggle]');

export function BookmarksSection() {
  const { chatId } = useActiveIdentity();
  const { rows, pending, change } = useBookmarks(chatId ?? undefined);
  const dismiss = useRightColumn((s) => s.dismiss);
  if (!chatId || rows.length === 0) return null;
  const jump = async (messageId: string) => {
    try {
      const outcome = await jumpToActivitySource(chatId, { messageId }, dismiss);
      if (outcome === 'missing') mfToast.info('The bookmarked turn is no longer in this transcript');
    } catch (error) {
      mfToast.error('Couldn’t open the bookmarked turn', { description: errorMessage(error) });
    }
  };
  const removeWithKey = async (event: KeyboardEvent<HTMLButtonElement>, row: TurnBookmark) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    event.preventDefault();
    const next = neighbour(event.currentTarget);
    await change(row, false);
    if (document.activeElement === document.body) next?.focus();
  };
  return (
    <PanelSection section="bookmarks" data-testid="session-panel-bookmarks">
      {rows.map((row) => (
        <ContextMenu key={row.messageId}>
          <ContextMenuTrigger asChild>
            <PanelRow
              data-testid="session-panel-bookmark-jump"
              label={row.excerpt}
              value={row.turnTime ? clock(row.turnTime) : undefined}
              aria-keyshortcuts="Delete"
              onClick={() => void jump(row.messageId)}
              onKeyDown={(event) => void removeWithKey(event, row)}
            />
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem
              data-testid="session-panel-bookmark-remove"
              disabled={pending.has(row.messageId)}
              onSelect={() => void change(row, false)}
            >
              <BookmarkX /> Remove bookmark
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ))}
    </PanelSection>
  );
}
