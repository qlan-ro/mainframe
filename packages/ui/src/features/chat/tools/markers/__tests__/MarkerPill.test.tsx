import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AssistantRuntimeProvider, useExternalStoreRuntime, type ThreadMessage } from '@assistant-ui/react';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { EventMarker } from '../EventMarker';
import { Zap } from 'lucide-react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkerPill, type MarkerPillProps } from '../MarkerPill';

let pills = 0;
const show = (props: Partial<MarkerPillProps> = {}) =>
  render(
    <TooltipProvider>
      <MarkerPill
        rowKey={`pill-${++pills}`}
        testId="pill"
        icon={Zap}
        label="Used skill"
        activityId="call-1"
        {...props}
      />
    </TooltipProvider>,
  );

it('opens a card under it, its own disclosure first in the row found by its call', () => {
  const { container } = show({ children: <p>SKILL.md</p> });
  const pill = screen.getByTestId('pill');
  expect(container.querySelector('[data-activity-id="call-1"] [aria-expanded]')).toBe(pill);
  expect(pill).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(pill);
  expect(pill).toHaveAttribute('aria-expanded', 'true');
  expect(document.getElementById(pill.getAttribute('aria-controls')!)).toHaveTextContent('SKILL.md');
});

it('is no control with nothing to open, spins while it runs and reads failed in rose', () => {
  const { unmount } = show({ state: 'running', receipt: '18s' });
  const pill = screen.getByTestId('pill');
  expect(pill).toBeDisabled();
  expect(pill).not.toHaveAttribute('aria-expanded');
  expect(pill).toHaveTextContent('Used skill·18s');
  expect(pill.querySelector('.animate-spin')).not.toBeNull();
  expect(pill).not.toHaveClass('text-fail');
  unmount();
  show({ state: 'failed' });
  expect(screen.getByTestId('pill')).toHaveClass('text-fail');
});

it('says a cut-off title in full on keyboard focus, and is no stop when it fits', async () => {
  const user = userEvent.setup();
  const target = 'Check every link in the upgrade guide against the published site';
  const { unmount } = show({ target });
  await user.tab();
  expect(document.body).toHaveFocus();
  unmount();

  const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(400);
  try {
    show({ target });
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`Used skill ${target}`);
  } finally {
    width.mockRestore();
  }
});

const worktreePath = '/workspace/sample/.worktrees/format-cleanup';

function EnterWorktree() {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: [], onNew: async () => {} });
  const part = {
    type: 'tool-call',
    toolName: 'EnterWorktree',
    toolCallId: 'enter',
    args: {},
    argsText: '',
    result: JSON.stringify({ worktreePath }),
    status: { type: 'complete' },
  } as ToolPart;
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        <EventMarker unit={{ key: 'enter', part } as TurnUnit} part={part} />
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

it.each(['hover', 'keyboard focus'])('shows the path-only EnterWorktree tooltip on %s', async (gesture) => {
  const user = userEvent.setup();
  render(<EnterWorktree />);
  const pill = screen.getByTestId('chat-marker-enterworktree');
  expect(pill).toHaveTextContent(worktreePath);
  const trigger = pill.closest<HTMLElement>('[data-slot="tooltip-trigger"]')!;
  expect(trigger).toBeInTheDocument();
  if (gesture === 'hover') {
    await user.hover(trigger);
  } else {
    await user.tab();
    expect(trigger).toHaveFocus();
  }
  expect(await screen.findByRole('tooltip')).toHaveTextContent(worktreePath);
});
