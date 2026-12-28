/**
 * The strip under a URL tab's toolbar while its tunnel's DNS check has timed
 * out (#438). It sits outside the webview frame, which a native webview draws
 * over, so it stays visible while the page loads behind it.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';

export function UrlTabDnsNotice({ onRecheck, checking }: { onRecheck: () => void; checking: boolean }) {
  return (
    <div
      data-testid="url-tab-dns-notice"
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 py-1.5"
    >
      <span className="size-2 shrink-0 rounded-full bg-warning-dot" />
      <FadeLabel className="flex-1 text-xs text-muted-foreground">
        The tunnel’s address isn’t ready yet, so the page may not load.
      </FadeLabel>
      <Button data-testid="url-tab-dns-retry" variant="outline" size="xs" onClick={onRecheck} busy={checking}>
        Check again
      </Button>
    </div>
  );
}
