import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import type { ReactNode } from 'react';
import { useOnAgentPage } from '@/features/chat/agent-pages';
import { Button } from '@/components/ui/button';

/** A sub-agent's tab uses four of these (`agent-status`); a delegated task's record has them all. */
export type AgentStatus = 'running' | 'needs-you' | 'queued' | 'completed' | 'failed' | 'stopped' | 'cancelled';

const STATUS: Record<AgentStatus, { label: string; className: string }> = {
  running: { label: 'running', className: 'text-muted-foreground' },
  'needs-you': { label: 'needs you', className: 'font-medium text-warning' },
  queued: { label: 'queued', className: 'text-muted-foreground' },
  completed: { label: 'done', className: 'text-muted-foreground' },
  failed: { label: 'failed', className: 'text-fail' },
  stopped: { label: 'stopped', className: 'text-muted-foreground' },
  cancelled: { label: 'stopped', className: 'text-muted-foreground' },
};

interface AgentStatusLabelProps {
  status: AgentStatus;
  /** Instead of the status's own word. */
  label?: string;
  testId: string;
}

export function AgentStatusLabel({ status, label, testId }: AgentStatusLabelProps) {
  const { label: word, className } = STATUS[status];
  return (
    <span
      data-testid={testId}
      data-status={status}
      className={`shrink-0 text-meta/[1.45] in-[[role=group]]:before:mr-1.5 in-[[role=group]]:before:font-normal in-[[role=group]]:before:text-muted-foreground in-[[role=group]]:before:content-['·'] ${className}`}
    >
      {status === 'running' && <Spinner aria-hidden role="presentation" className="mr-1 inline size-3" />}
      {label ?? word}
    </span>
  );
}

/** Immediate, as every Stop is (K4): no confirmation. */
export function StopButton({ title, busy, onStop, testId }: StopButtonProps) {
  return (
    <Button
      data-testid={testId}
      variant="ghost"
      size="xs"
      aria-label={`Stop ${title}`}
      busy={busy}
      onClick={onStop}
      className="shrink-0 text-destructive hover:bg-destructive/12 hover:text-destructive"
    >
      Stop
    </Button>
  );
}

interface StopButtonProps {
  title: string;
  busy: boolean;
  onStop: () => void;
  testId: string;
}

interface ConversationFooterProps {
  testId: string;
  title: string;
  kind: ReactNode;
  children?: ReactNode;
}

/** Under a tab. A phone's page has the app's own footer. */
export function ConversationFooter({ testId, title, kind, children }: ConversationFooterProps) {
  if (useOnAgentPage()) return null;
  return (
    <div
      role="group"
      aria-label={title}
      data-testid={testId}
      className="order-last flex shrink-0 items-center justify-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground"
    >
      <FadeLabel>{kind}</FadeLabel>
      {children}
    </div>
  );
}
