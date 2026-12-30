import type { ReactNode } from 'react';
import { FadeName } from '@/features/chat/parts/FadeName';
import { cn } from '@/lib/utils';
import { InlineReply } from './InlineReply';
import type { RowStatus } from './tool-icons';

const WORDS: Partial<Record<RowStatus, string>> = {
  success: 'done',
  failed: 'failed',
  'needs-you': 'needs you',
  queued: 'queued',
  stopped: 'stopped',
  interrupted: 'interrupted',
};

interface AgentLineProps {
  testId: string;
  name: string;
  status: RowStatus;
  /** How long it has run. It stands in for "running". */
  duration?: string;
  /** What it does now, or what it found. */
  detail?: ReactNode;
  /** Absent in a list of agents. */
  icon?: ReactNode;
  tool?: string;
  toolCallId?: string;
  onOpen: () => void;
}

/** An agent in the phone's transcript: its name and how it stands, then what it does or found. A tap opens its page. */
export function AgentLine({ testId, name, status, duration, detail, icon, tool, toolCallId, onOpen }: AgentLineProps) {
  const state = status === 'running' ? (duration ?? 'running') : WORDS[status];
  const spoken = status === 'running' ? ['running', duration] : [state];
  return (
    <div
      data-testid={testId}
      data-tool={tool}
      data-activity-id={toolCallId}
      data-status={status}
      data-agent-line
      className="relative flex min-w-0 gap-2 py-1.5"
    >
      {icon && <span className="flex h-5 shrink-0 items-center text-muted-foreground [&_svg]:size-4">{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-3">
          <FadeName className="flex-1 font-medium text-foreground">{name}</FadeName>
          {state && (
            <span
              data-testid={`${testId}-state`}
              className={cn(
                'shrink-0 text-muted-foreground tabular-nums',
                status === 'failed' && 'text-fail',
                status === 'needs-you' && 'font-medium text-warning',
              )}
            >
              {state}
            </span>
          )}
        </span>
        <span className="min-w-0 text-title text-muted-foreground">
          {detail || (status === 'running' ? 'Starting…' : null)}
        </span>
      </span>
      <button
        type="button"
        data-testid={`${testId}-open`}
        aria-label={['Open ' + name, ...spoken].filter(Boolean).join(', ')}
        onClick={onOpen}
        className="absolute inset-y-0 -inset-x-2 rounded-lg outline-none focus-visible:focus-line-inset active:bg-foreground/6"
      />
    </div>
  );
}

/** What an agent does or found, on one line. */
export function AgentDetail({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <FadeName data-testid="chat-agent-preview">
      <InlineReply text={text.slice(0, 300)} />
    </FadeName>
  );
}
