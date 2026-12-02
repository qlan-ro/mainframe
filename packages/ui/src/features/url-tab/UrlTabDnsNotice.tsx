/**
 * The strip under a URL tab's toolbar while its tunnel's DNS check has timed
 * out (#438). It sits outside the webview frame, which a native webview draws
 * over, so it stays visible while the page loads behind it.
 */
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function UrlTabDnsNotice({ onRecheck, checking }: { onRecheck: () => void; checking: boolean }) {
  return (
    <div
      data-testid="url-tab-dns-notice"
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 py-1.5"
    >
      <span className="size-2 shrink-0 rounded-full bg-warning-dot" />
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        The tunnel’s address hasn’t resolved yet, so the page may not load.
      </span>
      <Button data-testid="url-tab-dns-retry" variant="outline" size="xs" onClick={onRecheck} disabled={checking}>
        {checking && <Loader2 className="animate-spin" />}
        Check again
      </Button>
    </div>
  );
}
