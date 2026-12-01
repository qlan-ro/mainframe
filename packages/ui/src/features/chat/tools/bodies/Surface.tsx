import { CodeBlockFooter } from '@/components/ui/code-block';
import { Button } from '@/components/ui/button';
/** What a row opens on: one grey surface, 8 px corners, mono 12/19 (T1). */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRetainedValue } from '@/components/ui/disclosure-state';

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

const PREVIEW_LINES = 12;

/** A long body shows its first lines and says how many more there are. */
export function useClampedLines<T>(id: string, lines: readonly T[], limit = PREVIEW_LINES) {
  const [all, setAll] = useRetainedValue(`all-lines:${id}`, false);
  // Two more lines cost less than the control that would hide them.
  const clamped = !all && lines.length > limit + 2;
  return {
    shown: clamped ? lines.slice(0, limit) : lines,
    hidden: clamped ? lines.length - limit : 0,
    showAll: () => setAll(true),
  };
}

export function ShowMore({
  label, onClick, testId, expanded = false,
}: { label: string; onClick: () => void; testId: string; expanded?: boolean }) {
  return (
    <CodeBlockFooter data-clamp={expanded ? 'expanded' : 'collapsed'}>
      <Button type="button" variant="ghost" size="xs" className="focus-visible:focus-line-inset" data-testid={testId} aria-expanded={expanded} onClick={onClick}>
        {label}
      </Button>
    </CodeBlockFooter>
  );
}
