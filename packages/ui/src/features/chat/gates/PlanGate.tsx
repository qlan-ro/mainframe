import { useEffect, useRef, useState, type RefObject } from 'react';
import { SquareCheckIcon } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { planDrafts, type PlanDraft } from './gate-drafts';
import { gateEyebrow, type GateContext, type ReplyFn } from './gate-types';
import { cn } from '@/lib/utils';
import { UnattendedConfirmDialog } from '../composer/config-toolbar/UnattendedConfirmDialog';
import { useUnattendedGuard } from '../composer/config-toolbar/use-unattended-confirm';
import {
  GateActions,
  GateCardShell,
  GateHead,
  GATE_BUTTON,
  GATE_OUTLINE,
  GATE_PINNED,
  GATE_PRIMARY,
} from './shared/GateShell';
import { markdownComponents } from '../parts/markdown-text';
import { urlTransform, remarkAppLinks } from '../parts/markdown-url-transform';
import { buildPlanResponse } from './build-control-response';
import { PlanExecModeControl } from './PlanExecModeControl';
import { PlanClearContextCheck } from './PlanClearContextCheck';

// The gate's preview and the durable PlanBubble record are the same plan, so
// they render through the same markdown map and plugin set — the gate used to
// carry a near-duplicate map of its own.
const REMARK_PLUGINS = [remarkGfm, remarkAppLinks, remarkBreaks];

export interface PlanGateProps {
  entry: ChatPermissionEntry;
  reply: ReplyFn;
  /** Resolved by the mount from the chat's adapter; omitted means no Auto segment. */
  autoAllowed?: boolean;
  /** The asking chat: approving into Unattended asks once per session (C13). */
  chatId?: string;
  /** The mode the composer's permissions control names ("then Auto-Edits"), preselected (G3). */
  composerMode?: ExecutionMode;
  context?: GateContext;
}

// ---------------------------------------------------------------------------
// Plan body — scrollable pre-formatted plan text
// ---------------------------------------------------------------------------

function PlanBody({ plan }: { plan: string }) {
  return (
    <div
      data-gate-plan-body
      className="aui-md scroll-fade-y max-h-[clamp(5rem,calc(45vh_-_12rem),19rem)] overflow-auto border-t border-border px-4 py-3 text-transcript text-foreground [&_:is(h1,h2,h3,h4)]:mt-0! [&_:is(h1,h2,h3,h4)]:mb-1.5! [&_:is(h1,h2,h3,h4)]:text-transcript! [&_:is(h1,h2,h3,h4)]:font-semibold! [&_:is(h1,h2,h3,h4)]:text-foreground! [&_li]:my-0! [&_li+li]:mt-0.5! [&_ol]:my-0! [&_ol]:pl-5!"
    >
      <Markdown remarkPlugins={REMARK_PLUGINS} urlTransform={urlTransform} components={markdownComponents}>
        {plan}
      </Markdown>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Controls panel — exec-mode selector + clear-context checkbox
// ---------------------------------------------------------------------------

function ControlsPanel({
  execMode,
  setExecMode,
  clearContext,
  setClearContext,
  autoAllowed,
}: {
  execMode: ExecutionMode;
  setExecMode: (m: ExecutionMode) => void;
  clearContext: boolean;
  setClearContext: (v: boolean) => void;
  autoAllowed?: boolean;
}) {
  return (
    <div className="mx-4 my-3 flex flex-wrap items-center gap-3 ">
      <PlanExecModeControl value={execMode} onChange={setExecMode} autoAllowed={autoAllowed} />
      <div className="flex-1" />
      <PlanClearContextCheck checked={clearContext} onChange={setClearContext} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Action row — approve / keep-planning
// ---------------------------------------------------------------------------

function ActionRow({
  approveRef,
  onApprove,
  onKeepPlanning,
  onReject,
}: {
  approveRef: RefObject<HTMLButtonElement | null>;
  onApprove: () => void;
  onKeepPlanning: () => void;
  onReject: () => void;
}) {
  const touch = document.documentElement.dataset.transcriptDensity === 'touch';
  const approve = (
    <Button
      size="sm"
      ref={approveRef}
      data-testid="chat-plan-approve"
      onClick={onApprove}
      className={cn('flex-1', GATE_BUTTON, GATE_PRIMARY)}
    >
      Approve &amp; run
    </Button>
  );
  return (
    <GateActions className={cn('flex-nowrap', GATE_PINNED)}>
      {!touch && approve}
      <Button
        variant="outline"
        size="sm"
        className={cn(GATE_BUTTON, GATE_OUTLINE)}
        data-testid="chat-plan-keep-planning"
        onClick={onKeepPlanning}
      >
        Keep planning
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn(GATE_BUTTON, GATE_OUTLINE)}
        data-testid="chat-plan-reject"
        onClick={onReject}
      >
        Reject
      </Button>
      {touch && approve}
    </GateActions>
  );
}

// ---------------------------------------------------------------------------
// Revise row — feedback textarea + send button
// ---------------------------------------------------------------------------

function ReviseRow({
  feedback,
  setFeedback,
  onSend,
  onCancel,
}: {
  feedback: string;
  setFeedback: (v: string) => void;
  onSend: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className={cn(
        'flex animate-in flex-col gap-2 bg-card px-4 pt-2 pb-3 duration-150 fade-in-0 slide-in-from-top-1',
        GATE_PINNED,
      )}
    >
      <Textarea
        data-testid="chat-plan-feedback-input"
        rows={3}
        placeholder="What should be changed..."
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        className="min-h-[77px] resize-none rounded-md border-input bg-card px-2.5 py-2 text-row md:text-row shadow-none dark:bg-card"
      />
      <div className="flex items-center justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          className={cn(GATE_BUTTON, GATE_OUTLINE)}
          data-testid="chat-plan-revise-cancel"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          className={cn(GATE_BUTTON, GATE_PRIMARY)}
          data-testid="chat-plan-send-feedback"
          disabledReason={feedback.trim() ? undefined : 'Write what to change first'}
          onClick={onSend}
        >
          Send feedback
        </Button>
      </div>
    </div>
  );
}

/** The owner's choices, kept when the card goes away unanswered. */
function usePlanDraft({ entry, chatId, composerMode, autoAllowed }: PlanGateProps) {
  const { request } = entry;
  const offered = composerMode !== 'auto' || autoAllowed === true;
  const [draft, setDraft] = useState<PlanDraft>(
    () =>
      planDrafts.read(chatId, request) ?? {
        clearContext: false,
        revising: false,
        feedback: '',
      },
  );
  const change = (part: Partial<PlanDraft>) => setDraft((previous) => ({ ...previous, ...part }));
  useEffect(() => planDrafts.keep(chatId, request, draft), [chatId, request, draft]);
  return { ...draft, execMode: draft.execMode ?? ((offered && composerMode) || 'default'), change };
}

// ---------------------------------------------------------------------------
// PlanGate
// ---------------------------------------------------------------------------

/** The plan's first `# ` heading outside a code block, taken out of the text only when it opens the plan. */
export function planTitle(plan: string): { title?: string; body: string } {
  let fenced = false;
  const lines = plan.split('\n');
  for (const [index, line] of lines.entries()) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const title = fenced ? undefined : /^#\s+(.*\S)\s*$/.exec(line)?.[1];
    if (!title) continue;
    const opens = lines.slice(0, index).every((before) => before.trim() === '');
    return { title, body: opens ? lines.slice(index + 1).join('\n') : plan };
  }
  return { body: plan };
}

export function PlanGate(props: PlanGateProps) {
  const { entry, reply, autoAllowed, chatId, composerMode, context } = props;
  const { execMode, clearContext, revising, feedback, change } = usePlanDraft(props);

  const plan = (entry.request.input.plan as string | undefined) ?? '';

  const { title, body } = planTitle(plan);
  const unattended = useUnattendedGuard(chatId ?? null);
  const approveButton = useRef<HTMLButtonElement>(null);

  const handleApprove = () => {
    const approve = () =>
      void reply(buildPlanResponse(entry, { kind: 'approve', executionMode: execMode, clearContext }));
    unattended.run(execMode, composerMode ?? 'default', approve);
  };

  const handleSendFeedback = () => {
    if (!feedback.trim()) return;
    void reply(buildPlanResponse(entry, { kind: 'revise', feedback }));
  };

  const handleReject = () => {
    void reply(buildPlanResponse(entry, { kind: 'reject' }));
  };

  return (
    <div data-testid="chat-plan-gate">
      <GateCardShell>
        <GateHead
          icon={<SquareCheckIcon className="size-3.5" />}
          tileClassName="bg-primary/12 text-accent-ink"
          eyebrow={gateEyebrow(title ? 'Ready to implement' : 'Plan', context, { withTitle: true })}
          title={title || 'Ready to implement'}
          titleClassName={title ? 'truncate' : undefined}
        />
        {body && <PlanBody plan={body} />}
        <ControlsPanel
          execMode={execMode}
          setExecMode={(mode) => change({ execMode: mode })}
          clearContext={clearContext}
          setClearContext={(clear) => change({ clearContext: clear })}
          autoAllowed={autoAllowed}
        />
        {revising ? (
          <ReviseRow
            feedback={feedback}
            setFeedback={(text) => change({ feedback: text })}
            onSend={handleSendFeedback}
            onCancel={() => change({ revising: false })}
          />
        ) : (
          <ActionRow
            approveRef={approveButton}
            onApprove={handleApprove}
            onKeepPlanning={() => change({ revising: true })}
            onReject={handleReject}
          />
        )}
      </GateCardShell>
      <UnattendedConfirmDialog confirm={unattended} returnFocus={() => approveButton.current?.focus()} />
    </div>
  );
}
