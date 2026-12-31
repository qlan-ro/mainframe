/** What the bot set going, as a card: a session's name, how it stands and the way into it, or an automation. */
import { ChevronRight, CircleAlert, GitBranch } from 'lucide-react';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { LazyAutomationCard } from '@/features/assistant-automations/LazyAutomationCard';
import { parseLaunchedChat } from '../../orchestration/launched-chat';
import { useDelegatedTask, useOpenChild } from '../../orchestration/use-delegated-task';
import { resolveResultText } from '../../tools/shared';
import type { RowStatus } from '../turn/tool-icons';
import { LAUNCH_TOOL } from './bot-turns';

function stateWords(status: RowStatus, duration?: string): string {
  const time = duration ? ` for ${duration}` : '';
  switch (status) {
    case 'running':
      return `Working${time}`;
    case 'needs-you':
      return 'Waiting for you';
    case 'queued':
      return 'Waiting to start';
    case 'success':
      return duration ? `Done in ${duration}` : 'Done';
    case 'failed':
      return 'Failed';
    case 'stopped':
      return 'Stopped';
    case 'interrupted':
      return 'Interrupted by a restart';
    default:
      return 'Started';
  }
}

interface CardProps {
  id: string;
  title: string;
  words: string;
  status: RowStatus;
  onOpen?: () => void;
}

function Card({ id, title, words, status, onOpen }: CardProps) {
  const failed = status === 'failed';
  const Icon = failed ? CircleAlert : GitBranch;
  return (
    <button
      type="button"
      data-testid={`bot-session-${id}`}
      data-activity-id={id}
      disabled={!onOpen}
      onClick={onOpen}
      className="-ml-(--mf-tr-outset) flex w-85 max-w-full min-w-0 items-center gap-3 rounded-[16px] border border-border bg-card px-3.5 py-2 text-left enabled:hover:bg-sidebar-accent focus-visible:focus-line"
    >
      <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', failed && 'text-fail')} />
      <span className="flex min-w-0 flex-1 flex-col">
        <FadeLabel className="text-body font-medium">{title}</FadeLabel>
        <span
          className={cn(
            'text-meta text-muted-foreground tabular-nums',
            failed && 'text-fail',
            status === 'needs-you' && 'text-warning',
          )}
        >
          {words}
        </span>
      </span>
      {onOpen && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
}

function DelegatedCard({ unit, part }: { unit: TurnUnit; part: ToolPart }) {
  const { parsed, status, title, duration, openChild } = useDelegatedTask({ unit, part });
  const words = !parsed && status === 'failed' ? 'Couldn’t start' : stateWords(status, duration);
  return <Card id={part.toolCallId} title={title} words={words} status={status} onOpen={openChild} />;
}

function LaunchedCard({ part }: { part: ToolPart }) {
  const launched = part.isError ? null : parseLaunchedChat(resolveResultText(part.result).text);
  const { child, needsYou, openChild } = useOpenChild(
    launched ? { childChatId: launched.id, title: launched.title } : null,
    'session',
  );
  const running = child?.custom.isRunning === true || (part.result === undefined && !part.isError);
  const status: RowStatus = part.isError ? 'failed' : needsYou ? 'needs-you' : running ? 'running' : 'unknown';
  const title = child?.title ?? launched?.title ?? (argText(part, 'title') || 'Session');
  const words = part.isError ? 'Couldn’t start' : stateWords(status);
  return <Card id={part.toolCallId} title={title} words={words} status={status} onOpen={openChild} />;
}

/** What the bot set going: a session it started, or an automation it proposes. */
export function WorkCard({ unit, part }: { unit: TurnUnit; part: ToolPart }) {
  if (toolKind(part.toolName) === 'automation-proposal') return <LazyAutomationCard part={part} />;
  return part.toolName === LAUNCH_TOOL ? <LaunchedCard part={part} /> : <DelegatedCard unit={unit} part={part} />;
}
