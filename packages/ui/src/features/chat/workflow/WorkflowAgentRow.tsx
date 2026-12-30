/**
 * One agent step inside a phase: spine pip, mono label, observed metrics, and
 * an opt-in note disclosure instead of the old truncated detail line. The note
 * is the same single detail (stale > error > result > tool precedence, AC 11)
 * — errors and stale notes open themselves, the rest sit behind the chevron.
 * `model`, `attempt` and the tool-call count stay in the row's hover hint (D19).
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useState } from 'react';
import { OpenAgentPage } from '../agent-pages';
import type { RowStatus } from '../messages/turn/tool-icons';
import { AgentDetail, AgentLine } from '../messages/turn/AgentLine';
import { ChevronDown, PanelRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Hint } from '@/components/ui/hint';
import {
  agentDetailKind,
  agentDetailLine,
  agentTitle,
  formatAgentDuration,
  formatAgentTokens,
  type DetailKind,
  type ViewAgent,
  type ViewRun,
} from './workflow-agent-view';
import { agentPipStatus, type PhaseStatus } from './workflow-phase-view';
import { WorkflowPip } from './WorkflowPip';
import { useWorkflowAgentOpener } from './workflow-agent-opener';

const NOTE_TONE: Record<DetailKind, string> = {
  stale: 'text-muted-foreground',
  error: 'text-fail',
  result: 'text-muted-foreground',
  tool: 'text-muted-foreground',
};

const LINE_STATUS: Record<PhaseStatus, RowStatus> = {
  pending: 'queued',
  running: 'running',
  done: 'success',
  failed: 'failed',
  unknown: 'unknown',
};

/** What went wrong surfaces itself; results and tool lines wait for a click. */
const OPENS_ITSELF: Record<DetailKind, boolean> = { stale: true, error: true, result: false, tool: false };

export function WorkflowAgentRow({ agent, run, last = true }: { agent: ViewAgent; run: ViewRun; last?: boolean }) {
  const note = agentDetailLine(agent, run);
  const kind = agentDetailKind(agent);
  const hasNote = note !== null && kind !== null;
  const autoOpen = kind !== null && OPENS_ITSELF[kind];
  const [open, setOpen] = useState(autoOpen);
  const openAgent = useWorkflowAgentOpener();

  const onPhone = useContext(OpenAgentPage) !== null;
  // A failure that lands after mount must still surface its note.
  const [wasAutoOpen, setWasAutoOpen] = useState(autoOpen);
  if (wasAutoOpen !== autoOpen) {
    setWasAutoOpen(autoOpen);
    if (autoOpen) setOpen(true);
  }

  if (onPhone && openAgent)
    return (
      <div className="px-2">
        <AgentLine
          testId={`chat-workflow-agent-${agent.agentId || agent.index}`}
          name={agent.label || 'Workflow agent'}
          status={LINE_STATUS[agentPipStatus(agent)]}
          duration={formatAgentDuration(agent.durationMs)}
          detail={note && <AgentDetail text={note} />}
          onOpen={() => openAgent(agent)}
        />
      </div>
    );

  return (
    <div data-testid={`chat-workflow-agent-${agent.agentId}`} data-state={agent.state} className="relative pl-4">
      <span aria-hidden className={cn('absolute top-0 left-[5.5px] w-px bg-border', last ? 'h-[11px]' : 'bottom-0')} />
      <span className="absolute top-2 left-[3px]">
        <WorkflowPip status={agentPipStatus(agent)} className="size-1.5" />
      </span>
      {/* The hint wraps the header rather than triggering on it: a note-less row
          disables the button, and a disabled button swallows pointer events. */}
      <Hint label={agentTitle(agent)}>
        <span className="flex">
          <AgentToggle agent={agent} hasNote={hasNote} open={open} onToggle={() => setOpen((o) => !o)} />
          {openAgent && (
            <button
              type="button"
              data-testid={`chat-workflow-agent-open-${agent.agentId || agent.index}`}
              aria-label={`Open ${agent.label} in the workspace`}
              onClick={() => openAgent(agent)}
              className="ml-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground"
            >
              <PanelRight className="size-3" aria-hidden />
            </button>
          )}
        </span>
      </Hint>
      {hasNote && open && (
        <div
          data-testid={`chat-workflow-agent-note-${agent.agentId}`}
          className={cn(
            'mt-px mb-1.5 rounded-sm border border-border bg-muted/40 px-1.5 py-1 text-xs leading-relaxed break-words',
            NOTE_TONE[kind],
          )}
        >
          {note}
        </div>
      )}
    </div>
  );
}

/** The row's header: label, metrics, and the chevron when there is a note to open. */
function AgentToggle({
  agent,
  hasNote,
  open,
  onToggle,
}: {
  agent: ViewAgent;
  hasNote: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={`chat-workflow-agent-toggle-${agent.agentId}`}
      disabled={!hasNote}
      onClick={onToggle}
      className="flex h-5.5 w-full items-center gap-1.5 text-left"
    >
      <FadeLabel
        className={cn(
          'flex-1 font-mono text-xs',
          agent.state === 'unknown' ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {agent.label}
      </FadeLabel>
      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
        {/* A just-spawned agent has no usage yet — "0 · 2s" is noise. */}
        {agent.tokens > 0 ? `${formatAgentTokens(agent.tokens)} · ` : ''}
        {formatAgentDuration(agent.durationMs)}
      </span>
      {hasNote && (
        <ChevronDown
          size={10}
          className={cn('shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')}
          aria-hidden
        />
      )}
    </button>
  );
}
