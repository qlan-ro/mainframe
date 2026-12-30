import type { ReactNode } from 'react';
import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useOnAgentPage } from '@/features/chat/agent-pages';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TabFacts } from '@/features/workspace-tab/TabFacts';
import { howLong, runningFor, useSince } from '@/features/workspace-tab/how-long';

/** A sub-agent's tab uses four of these (`agent-status`); a delegated task's record has them all. */
export type AgentStatus = 'running' | 'needs-you' | 'queued' | 'completed' | 'failed' | 'stopped' | 'cancelled';

const STATUS: Record<AgentStatus, { label: string; className?: string }> = {
  running: { label: 'running' },
  'needs-you': { label: 'needs you', className: 'font-medium text-warning' },
  queued: { label: 'queued' },
  completed: { label: 'done' },
  failed: { label: 'failed', className: 'text-fail' },
  stopped: { label: 'stopped' },
  cancelled: { label: 'stopped' },
};

interface AgentStatusLabelProps {
  status: AgentStatus;
  /** Instead of the status's own word. */
  label?: string;
  timing?: ToolTiming;
  testId: string;
}

/** How it stands, and for how long it runs or ran. */
export function AgentStatusLabel({ status, label, timing, testId }: AgentStatusLabelProps) {
  const { label: word, className } = STATUS[status];
  const running = status === 'running';
  const ran = useSince(running ? timing?.startedAt : undefined);
  const took = timing?.completedAt === undefined ? undefined : timing.completedAt - timing.startedAt;
  const time = running ? runningFor(ran) : status === 'completed' && took ? `done in ${howLong(took)}` : word;
  return (
    <span data-testid={testId} data-status={status} className={`flex shrink-0 items-center gap-1.5 ${className ?? ''}`}>
      {running && <Spinner aria-hidden role="presentation" className="size-3" />}
      {label ?? time}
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
      className="-mr-2 shrink-0 text-destructive hover:bg-destructive/12 hover:text-destructive"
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
  facts: readonly ReactNode[];
  /** How it stands and its Stop, at the right end. */
  children?: ReactNode;
}

/** Under a tab. A phone's page has the app's own footer. */
export function ConversationFooter({ testId, title, facts, children }: ConversationFooterProps) {
  if (useOnAgentPage()) return null;
  return (
    <div className="order-last shrink-0">
      <TabFacts facts={facts} end={children} testId={testId} label={title} />
    </div>
  );
}
