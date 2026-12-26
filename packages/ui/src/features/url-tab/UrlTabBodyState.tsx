/**
 * The body of a `url` workspace tab: the webview frame when there is something to
 * show, and one explicit state for every other resolver outcome (#281, AC9).
 * Mirrors `PreviewBodyState`'s frames so the two tab kinds read as one surface.
 */
import type { ReactNode, RefObject } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { UrlTabTarget } from './resolve-url-target';

interface UrlTabBodyStateProps {
  target: UrlTabTarget;
  suggestions?: ReactNode;
  device: 'desktop' | 'mobile';
  inspectActive: boolean;
  anchorRef: RefObject<HTMLDivElement | null>;
  onRetry: () => void;
}

function LoadedBody({
  device,
  inspectActive,
  anchorRef,
}: Pick<UrlTabBodyStateProps, 'device' | 'inspectActive' | 'anchorRef'>) {
  const inspectFrame = inspectActive ? 'outline outline-[2px] outline-primary -outline-offset-2' : '';
  const inspectBadge = inspectActive ? (
    <div
      data-testid="url-tab-inspect-active-indicator"
      className="absolute top-2 left-2 z-10 rounded-sm bg-accent-fill px-1.5 py-0.5 font-mono text-xs font-semibold text-primary-foreground"
    >
      Click or drag · Enter for page · Esc to finish
    </div>
  ) : null;

  return (
    <div data-testid="url-tab-body-loaded" className="absolute inset-0">
      {device === 'desktop' ? (
        <div className={`absolute inset-0 overflow-hidden rounded-md border border-border ${inspectFrame}`}>
          <div ref={anchorRef} className="absolute inset-0" />
          {inspectBadge}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center">
          <div className={`relative h-full w-full max-w-[390px] overflow-hidden ${inspectFrame}`}>
            <div ref={anchorRef} className="size-full" />
            {inspectBadge}
          </div>
        </div>
      )}
    </div>
  );
}

function MessageBody({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="absolute inset-0 grid place-items-center bg-card">
      <div className="flex max-w-[80%] flex-col items-center gap-2.5 text-center">{children}</div>
    </div>
  );
}

function FailureLine({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2 rounded-full bg-fail" />
      <span className="text-sm text-muted-foreground">{text}</span>
    </div>
  );
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  return (
    <Button data-testid="url-tab-retry" variant="outline" size="sm" onClick={onRetry}>
      Retry
    </Button>
  );
}

export function UrlTabBodyState({
  target,
  device,
  inspectActive,
  anchorRef,
  onRetry,
  suggestions,
}: UrlTabBodyStateProps) {
  if (target.kind === 'direct' || target.kind === 'tunnelled') {
    return <LoadedBody device={device} inspectActive={inspectActive} anchorRef={anchorRef} />;
  }

  if (target.kind === 'pending') {
    return (
      <MessageBody testId="url-tab-body-pending">
        <div className="flex items-center gap-2">
          <Loader2 className="size-3 animate-spin text-muted-foreground" />
          <span className="text-xs text-muted-foreground">Starting a tunnel for port {target.port}…</span>
        </div>
      </MessageBody>
    );
  }

  if (target.kind === 'rejected') {
    return (
      <MessageBody testId="url-tab-body-rejected">
        <FailureLine text={target.reason} />
      </MessageBody>
    );
  }

  if (target.kind === 'failed') {
    return (
      <MessageBody testId="url-tab-body-failed">
        <FailureLine text={target.error} />
        <RetryButton onRetry={onRetry} />
      </MessageBody>
    );
  }

  if (target.kind === 'stopped') {
    return (
      <MessageBody testId="url-tab-body-stopped">
        <FailureLine text={`The tunnel for port ${target.port} was stopped`} />
        <RetryButton onRetry={onRetry} />
      </MessageBody>
    );
  }

  // kind === 'invalid' — the address bar above is the only way out. An EMPTY
  // address is a blank tab someone just opened (⌘T), not a broken one, so it
  // gets a prompt rather than a failure.
  if (target.url === '') {
    return (
      <MessageBody testId="url-tab-body-blank">
        <span className="text-xs text-muted-foreground">Type an address above to open a page</span>
        {suggestions}
      </MessageBody>
    );
  }
  return (
    <MessageBody testId="url-tab-body-invalid">
      <FailureLine text="This tab’s saved address can’t be opened" />
      <span className="line-clamp-2 font-mono text-xs text-muted-foreground">{target.url}</span>
    </MessageBody>
  );
}
