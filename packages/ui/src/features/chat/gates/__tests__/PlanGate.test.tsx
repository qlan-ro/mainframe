/**
 * PlanGate — behavior tests.
 *
 * Strategy:
 *  - Component is fully prop-driven: no hooks, no context beyond TooltipProvider.
 *  - All expected values are hardcoded; ControlResponse objects are the contract
 *    and are never recomputed from the component under test.
 *  - Wrap renders in TooltipProvider for Radix compatibility.
 *
 * Behaviors covered:
 *  1. Root data-testid renders and plan text from request.input.plan is visible.
 *  2. Approve with no interaction → reply with default executionMode, no clearContext.
 *  3. Select yolo exec-mode, then approve → reply with executionMode:'yolo'.
 *  4. Check clear-context, then approve (default mode) → reply with clearContext:true.
 *  5. Feedback textarea hidden initially; Keep-planning reveals it; Send-feedback
 *     disabled while empty; typing trimmed text and sending → reply with deny+message.
 */
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { PlanGate } from '../PlanGate';
import type { ReplyFn } from '../gate-types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function wrap(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

function makeEntry(): ChatPermissionEntry {
  return {
    requestId: 'r1',
    askedAt: 1,
    request: {
      requestId: 'r1',
      toolName: 'ExitPlanMode',
      toolUseId: 'tu1',
      input: { plan: '1. First step\n2. Second step' },
      suggestions: [],
    },
    // PlanGate has its own bespoke approve/revise/reject UI and never reads
    // `options` — this fixture only satisfies `ChatPermissionEntry`'s shape.
    options: [],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PlanGate', () => {
  let reply: Mock<ReplyFn>;

  beforeEach(() => {
    reply = vi.fn<ReplyFn>();
  });

  // --- Behavior 1: root renders and plan text is visible ---

  it('renders chat-plan-gate root and shows plan text from request.input.plan', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    expect(screen.getByTestId('chat-plan-gate')).toBeInTheDocument();
    expect(screen.getByText(/First step/)).toBeInTheDocument();
    expect(screen.getByText(/Second step/)).toBeInTheDocument();
  });

  // --- head icon sits on the 14px step of the v2 scale and uses a checklist glyph ---

  it('the head icon tile renders a 14px checklist-style icon', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);
    const tile = screen.getByTestId('gate-head-tile');
    const icon = tile.querySelector('svg');
    expect(icon).toHaveClass('size-3.5');
    expect(icon).toHaveClass('lucide-square-check');
  });

  // --- exec-mode segmented control: outer radius and icon size ---

  it('the exec-mode segmented control outer container uses rounded-md (8px), not rounded-lg', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);
    const outer = screen.getByTestId('chat-plan-execmode-default').closest('div');
    expect(outer).toHaveClass('rounded-md');
    expect(outer).not.toHaveClass('rounded-lg');
  });

  it('the exec-mode option icons sit on the 12px step of the v2 scale', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);
    const icon = screen.getByTestId('chat-plan-execmode-default').querySelector('svg');
    expect(icon).toHaveClass('size-3');
  });

  // --- Behavior 2: approve with default exec-mode and unchecked clear-context ---

  it('approve with no other interaction calls reply with executionMode default and no clearContext key', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'ExitPlanMode',
      behavior: 'allow',
      updatedInput: makeEntry().request.input,
      executionMode: 'default',
    });
  });

  // --- Behavior 3: select yolo then approve ---

  it('approving into Unattended asks first, and a refusal approves nothing (C13)', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} chatId="plan-ask" />);
    fireEvent.click(screen.getByTestId('chat-plan-execmode-yolo'));
    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(reply).not.toHaveBeenCalled();
    expect(screen.getByTestId('composer-unattended-confirm')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('composer-unattended-confirm-cancel'));
    expect(reply).not.toHaveBeenCalled();
  });

  it('asks once per session: a chat already running unattended is not asked again', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} chatId="plan-yolo" composerMode="yolo" />);
    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(screen.queryByTestId('composer-unattended-confirm')).toBeNull();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ executionMode: 'yolo' }));
  });

  it('selecting yolo exec-mode, approving and confirming calls reply with executionMode yolo', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} chatId="plan-confirm" />);

    fireEvent.click(screen.getByTestId('chat-plan-execmode-yolo'));
    fireEvent.click(screen.getByTestId('chat-plan-approve'));
    fireEvent.click(screen.getByTestId('composer-unattended-confirm-confirm'));

    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'ExitPlanMode',
      behavior: 'allow',
      updatedInput: makeEntry().request.input,
      executionMode: 'yolo',
    });
  });

  // --- Behavior 4: check clear-context then approve with default exec-mode ---

  it('checking clear-context then approving with default mode calls reply with clearContext true', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    fireEvent.click(screen.getByTestId('chat-plan-clear-context'));
    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'ExitPlanMode',
      behavior: 'allow',
      updatedInput: makeEntry().request.input,
      executionMode: 'default',
      clearContext: true,
    });
  });

  // --- Behavior 5: keep-planning flow with trimmed feedback ---

  it('feedback textarea is hidden initially; keep-planning shows it; send-feedback disabled when empty; typing and sending calls reply with deny and trimmed message', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    // Textarea not present before Keep planning is clicked
    expect(screen.queryByTestId('chat-plan-feedback-input')).not.toBeInTheDocument();

    // Reveal the textarea
    fireEvent.click(screen.getByTestId('chat-plan-keep-planning'));

    const textarea = screen.getByTestId('chat-plan-feedback-input');
    expect(textarea).toBeInTheDocument();

    // The revise row mounts with an enter transition.
    expect(textarea.closest('div')).toHaveClass('animate-in', 'fade-in-0');

    // Send-feedback is disabled while textarea is empty
    const sendBtn = screen.getByTestId('chat-plan-send-feedback');
    expect(sendBtn).toBeDisabled();

    // Type text with leading/trailing whitespace
    fireEvent.change(textarea, { target: { value: '  please revise  ' } });

    // Send-feedback is enabled once there is non-blank content
    expect(sendBtn).not.toBeDisabled();

    fireEvent.click(sendBtn);

    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'ExitPlanMode',
      behavior: 'deny',
      message: 'please revise',
    });
  });

  // --- Behavior 6: reject sends bare deny immediately, no feedback textarea ---

  it('clicking Reject calls reply once with behavior deny and no message property', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    fireEvent.click(screen.getByTestId('chat-plan-reject'));

    expect(reply).toHaveBeenCalledTimes(1);
    const arg = reply.mock.calls[0]![0];
    expect(arg).toMatchObject({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'ExitPlanMode',
      behavior: 'deny',
    });
    expect(arg).not.toHaveProperty('message');
  });

  it('clicking Reject does not open the feedback textarea (reject is immediate, not revise)', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    fireEvent.click(screen.getByTestId('chat-plan-reject'));

    expect(screen.queryByTestId('chat-plan-feedback-input')).not.toBeInTheDocument();
  });

  // --- Behavior 8: approving renders no post-approval state of its own ---

  it('keeps the controls visible after approving (the gate is unmounted by the queue, not itself)', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(screen.getByTestId('chat-plan-approve')).toBeInTheDocument();
    expect(screen.getByTestId('chat-plan-execmode-default')).toBeInTheDocument();
    expect(screen.getByTestId('chat-plan-clear-context')).toBeInTheDocument();
  });

  // --- Selected exec-mode is announced, not class-only (E2E asserts it) ---

  it('marks the selected exec-mode option with aria-pressed', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    expect(screen.getByTestId('chat-plan-execmode-default')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chat-plan-execmode-yolo')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('chat-plan-execmode-yolo'));

    expect(screen.getByTestId('chat-plan-execmode-yolo')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chat-plan-execmode-default')).toHaveAttribute('aria-pressed', 'false');
  });

  // --- Behavior 7: keep-planning Cancel returns to the approve panel ---

  it('clicking Keep planning then Cancel returns to the approve panel without calling reply', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    // Initially the approve button is visible and the feedback textarea is not.
    expect(screen.getByTestId('chat-plan-approve')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-plan-feedback-input')).not.toBeInTheDocument();

    // Reveal the revise panel.
    fireEvent.click(screen.getByTestId('chat-plan-keep-planning'));

    expect(screen.getByTestId('chat-plan-feedback-input')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-plan-approve')).not.toBeInTheDocument();

    // Cancel returns to the approve panel.
    fireEvent.click(screen.getByTestId('chat-plan-revise-cancel'));

    expect(screen.getByTestId('chat-plan-approve')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-plan-feedback-input')).not.toBeInTheDocument();

    // reply must NOT have been called.
    expect(reply).not.toHaveBeenCalled();
  });
});

describe('PlanGate — preselects the composer mode (G3)', () => {
  const reply = vi.fn<ReplyFn>();
  const pressed = (mode: string) => screen.getByTestId(`chat-plan-execmode-${mode}`).getAttribute('aria-pressed');

  it('preselects Auto-Edits when the composer says "then Auto-Edits"', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} composerMode="acceptEdits" />);

    expect(pressed('acceptEdits')).toBe('true');
    expect(pressed('default')).toBe('false');
  });

  it('preselects Auto only when the adapter allows it', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} composerMode="auto" autoAllowed />);

    expect(pressed('auto')).toBe('true');
  });

  it('falls back to Interactive when the composer is on Auto but the adapter does not offer it', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} composerMode="auto" autoAllowed={false} />);

    expect(screen.queryByTestId('chat-plan-execmode-auto')).toBeNull();
    expect(pressed('default')).toBe('true');
  });

  it('defaults to Interactive with no composer mode', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} />);

    expect(pressed('default')).toBe('true');
  });

  it('approves into the preselected mode', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} composerMode="yolo" />);

    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ executionMode: 'yolo' }));
  });

  it('eyebrow names what a delegated task is working on, so two askers read apart', () => {
    wrap(
      <PlanGate
        entry={makeEntry()}
        reply={reply}
        context={{ asker: 'Codex task', title: 'Fix the login flow', more: 0 }}
      />,
    );

    expect(screen.getByText('Plan · Codex task · Fix the login flow')).toBeInTheDocument();
    expect(screen.getByText('Ready to implement')).toBeInTheDocument();
  });

  it('refusing Unattended puts focus back on Approve', async () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} chatId="focus-chat" />);
    fireEvent.click(screen.getByTestId('chat-plan-execmode-yolo'));
    fireEvent.click(screen.getByTestId('chat-plan-approve'));

    fireEvent.click(screen.getByTestId('composer-unattended-confirm-cancel'));

    await vi.waitFor(() => expect(screen.getByTestId('chat-plan-approve')).toHaveFocus());
  });

  it('eyebrow names the asker and how many more wait', () => {
    wrap(<PlanGate entry={makeEntry()} reply={reply} context={{ asker: 'planner', more: 1 }} />);

    expect(screen.getByText('Plan · planner · 1 more waiting')).toBeInTheDocument();
  });
});
