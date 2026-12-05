/** What a row opens on: one grey surface, 8 px corners, mono 12/19 (T1). */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Surface({
  className,
  children,
  testId,
  mono = true,
}: {
  className?: string;
  children: ReactNode;
  testId?: string;
  mono?: boolean;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'mf-editor-selectable min-w-0 overflow-x-auto rounded-[8px] bg-mf-tr-code text-foreground',
        mono && 'mf-tr-mono',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function KeyValue({
  label,
  hideLabel,
  tone,
  testId,
  children,
}: {
  label: string;
  hideLabel?: boolean;
  tone?: 'fail';
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className="px-3 py-2 not-first:border-t not-first:border-border">
      <div
        className={cn(
          hideLabel ? 'sr-only' : 'mf-tr-meta mb-0.5 font-sans font-medium text-muted-foreground',
          tone === 'fail' && 'text-fail',
        )}
      >
        {label}
      </div>
      {typeof children === 'string' ? (
        <pre data-testid={testId} className="whitespace-pre">
          {children}
        </pre>
      ) : (
        <div data-testid={testId}>{children}</div>
      )}
    </div>
  );
}

/** Text under or over a surface. */
export function BodyNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="mf-tr-meta mb-1.5 text-muted-foreground">
      {children}
    </p>
  );
}
