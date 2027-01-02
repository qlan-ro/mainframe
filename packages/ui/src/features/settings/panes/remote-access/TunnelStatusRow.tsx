import { FadeLabel } from '@/components/ui/fade-label';
import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CopyButton } from './CopyButton';
import type { TunnelUiState } from './use-tunnel-status';

interface TunnelStatusRowProps {
  state: TunnelUiState;
  url: string | null;
  onRetryVerify: () => void;
}

/**
 * Single source of truth for the tunnel-status pill (dot + URL + spinner /
 * warning) shared by Named and Quick sections so both render the same state
 * the same way.
 */
export function TunnelStatusRow({ state, url, onRetryVerify }: TunnelStatusRowProps): React.ReactElement | null {
  if (state === 'idle' || state === 'error') return null;

  if (state === 'waiting') {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-card p-2.5">
        <span className="size-2 shrink-0 rounded-full bg-warning-dot" />
        <span className="flex-1 text-xs text-muted-foreground">Couldn’t open the tunnel. Mainframe keeps trying.</span>
      </div>
    );
  }

  if (state === 'starting' || (state === 'verifying' && !url)) {
    return (
      <div className="flex items-center gap-2 p-2.5 bg-card border border-border rounded-md">
        <RotateCw size={12} className="animate-spin text-muted-foreground shrink-0" />
        <span className="text-xs text-muted-foreground flex-1">
          {state === 'starting' ? 'Starting tunnel…' : 'Verifying DNS…'}
        </span>
      </div>
    );
  }

  if (state === 'verifying' && url) {
    return (
      <div className="flex items-center gap-2 p-2.5 bg-card border border-border rounded-md">
        <RotateCw size={12} className="animate-spin text-muted-foreground shrink-0" />
        <span className="text-xs text-muted-foreground flex-1">
          Verifying DNS for <code className="text-foreground">{url}</code>…
        </span>
      </div>
    );
  }

  if (state === 'ready' && url) {
    return (
      <div className="flex items-center gap-2 p-2.5 bg-card border border-border rounded-md">
        <span className="size-2 rounded-full bg-success shrink-0" />
        <FadeLabel className="font-mono text-xs text-foreground flex-1">{url}</FadeLabel>
        <CopyButton text={url} testId="tunnel-url-copy-ready" />
      </div>
    );
  }

  if (state === 'unreachable' && url) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 p-2.5 bg-card border border-border rounded-md">
          <span className="size-2 rounded-full bg-warning-dot shrink-0" />
          <FadeLabel className="font-mono text-xs text-muted-foreground flex-1">{url}</FadeLabel>
          <CopyButton text={url} testId="tunnel-url-copy-unreachable" />
        </div>
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            DNS not yet propagated — tunnel may not be reachable. Pairing disabled.
          </p>
          <Button
            variant="outline"
            size="xs"
            data-testid="tunnel-recheck-verify"
            onClick={onRetryVerify}
            className="ml-2 shrink-0"
          >
            Re-check
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
