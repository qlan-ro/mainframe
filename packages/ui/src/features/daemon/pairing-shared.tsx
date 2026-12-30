/**
 * Shared pieces of the pairing dialog: the steps with the settled address, and the
 * notice card.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { CheckIcon, LockIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Lives here, not in AddRemoteDialog, so apply-pairing can read it without a cycle. */
export type DialogMode = 'add' | 'repair';

const STEPS = ['Connect', 'Pair'] as const;

const MARK = 'flex size-4.5 shrink-0 items-center justify-center rounded-full text-xs font-semibold';

/** Connect, then Pair, in one line. The address stands under them once it is settled. */
export function StepRail({ current, url }: { current: 0 | 1; url?: string }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <ol className="flex items-center gap-2.5">
        {STEPS.map((label, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={label} aria-current={active ? 'step' : undefined} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden className="mr-0.5 h-px w-8 bg-border" />}
              <span
                className={cn(
                  MARK,
                  done && 'bg-success text-primary-foreground',
                  active && 'bg-accent-fill text-primary-foreground',
                  !done && !active && 'bg-muted text-muted-foreground',
                )}
              >
                {done ? <CheckIcon aria-label="Done" className="size-2.5" strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={active ? 'font-medium text-foreground' : 'text-muted-foreground'}>{label}</span>
            </li>
          );
        })}
      </ol>
      {url && (
        <div className="flex min-w-0 items-center gap-1.5 pl-6.5 text-muted-foreground">
          <FadeLabel className="font-mono text-xs">{url}</FadeLabel>
          <LockIcon aria-hidden className="size-3 shrink-0" />
        </div>
      )}
    </div>
  );
}

export interface NoticeCardProps {
  children: React.ReactNode;
  testId?: string;
}

export function NoticeCard({ children, testId }: NoticeCardProps) {
  return (
    <div
      data-testid={testId}
      className="flex items-start gap-2 rounded-md border border-success/30 bg-success/10 px-2.5 py-2 text-foreground"
    >
      <CheckIcon className="size-3.5 shrink-0 text-success" />
      <span className="min-w-0 flex-1 text-xs">{children}</span>
    </div>
  );
}

/** `refused` is the endpoint policy rejecting the URL; no request was made. */
export type UrlPhase = 'idle' | 'verifying' | 'reachable' | 'unreachable' | 'refused';
