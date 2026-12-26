import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';

interface ErrorStateProps {
  part?: string;
  file?: boolean;
  error: Error | null | undefined;
  onRetry?: () => void;
  embedded?: boolean;
  componentStack?: string | null;
}

/** Full diagnostic bundle for the clipboard: error stack + React component stack. */
function buildDetails(error: Error | null | undefined, msg: string, componentStack?: string | null): string {
  const base = error?.stack?.trim() || msg;
  return componentStack ? `${base}\n\nComponent stack:${componentStack}` : base;
}

function CopyDetails({ details }: { details: string }) {
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(''), 1400);
    return () => clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setResult('Copied ✓');
    } catch {
      setResult('Couldn’t copy');
    }
  }
  return (
    <Button variant="outline" data-testid="error-state-copy" onClick={copy}>
      {result || 'Copy details'}
    </Button>
  );
}

export function ErrorState({ error, part, file, onRetry, embedded = false, componentStack }: ErrorStateProps) {
  const fallback = 'An unexpected error occurred while rendering this view.';
  const details = buildDetails(error, error?.message ?? fallback, componentStack);
  return (
    <div
      data-testid="error-state-root"
      role="alert"
      className={
        embedded
          ? 'relative grid size-full min-w-0 place-items-center overflow-auto bg-background'
          : 'absolute inset-0 grid place-items-center overflow-auto bg-background'
      }
    >
      <div className="flex w-full min-w-0 flex-col items-center gap-2 p-3 text-center">
        <TriangleAlert aria-hidden className="size-5 text-fail" />
        <FadeLabel className="max-w-full text-title font-semibold">
          {part ? 'Couldn’t show ' + part : 'Something went wrong'}
        </FadeLabel>
        {part && (
          <p className="text-meta text-muted-foreground">
            {file ? 'The file is safe and everything else keeps working.' : 'Everything else keeps working.'}
          </p>
        )}
        {!error && <p className="text-meta text-muted-foreground">{fallback}</p>}
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <CopyDetails details={details} />
          {!embedded && (
            <Button variant="outline" data-testid="error-state-reload" onClick={() => window.location.reload()}>
              Reload
            </Button>
          )}
          {onRetry && (
            <Button data-testid="error-state-retry" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
