import { BookmarkIcon, XIcon } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useBookmarks } from '@/features/turn-bookmarks/use-bookmarks';
import { mfToast } from '@/lib/toast';
import { PanelRow, PanelSection } from './PanelSection';
import { jumpToActivitySource } from './activity-source';
import { usePanelControl, type PanelColumnId } from './panel-control-store';

export function BookmarksSection({ columnId }: { columnId: PanelColumnId }) {
  const { chatId } = useActiveIdentity();
  const { rows, pending, change } = useBookmarks(chatId ?? undefined);
  const closeOverlay = usePanelControl((state) => state.setOverlayOpen);
  if (!chatId || rows.length === 0) return null;
  const jump = async (messageId: string) => {
    try {
      const outcome = await jumpToActivitySource(chatId, { messageId }, () => closeOverlay(columnId, false));
      if (outcome === 'missing') mfToast.info('The bookmarked turn is no longer in this transcript');
    } catch {
      mfToast.error('Could not open the bookmarked turn');
    }
  };
  return (
    <PanelSection section="bookmarks" data-testid="session-panel-bookmarks">
      <div className="mx-3.5 divide-y divide-border rounded-lg border border-border bg-muted/30">
        {rows.map((row) => (
          <div className="flex items-center pr-1" key={row.messageId}>
            <Hint label={row.excerpt}>
              <PanelRow
                className="mx-0 min-w-0 flex-1 px-2"
                data-testid="session-panel-bookmark-jump"
                icon={<BookmarkIcon />}
                label={row.excerpt}
                value={
                  row.turnTime
                    ? new Date(row.turnTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                    : undefined
                }
                onClick={() => void jump(row.messageId)}
              />
            </Hint>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove bookmark for ${row.excerpt}`}
              data-testid="session-panel-bookmark-remove"
              disabled={pending.has(row.messageId)}
              onClick={() => void change(row, false)}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </div>
    </PanelSection>
  );
}
