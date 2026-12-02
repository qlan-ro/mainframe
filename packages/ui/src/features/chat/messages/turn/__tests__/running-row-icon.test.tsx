import { expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, running, text, tool, user } from './fixtures';
import { row, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

it.each([
  ['ToolRow', 'terminal', bash('call', 'pnpm test')],
  [
    'AgentRow',
    'bot',
    tool({
      toolCallId: 'call',
      toolName: 'Task',
      args: { subagent_type: 'reviewer', description: 'Review the diff', prompt: 'Look' },
    }),
  ],
])('%s keeps its kind icon in the title slot while running', (_, icon, part) => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const view = show([user('Go'), assistant([{ ...part, ...running }], 'a', { running: true })], {
    isRunning: true,
  });
  const line = () => row('call')?.querySelector('[data-slot="trace-line"]');
  const expectIconBeforeTitle = () => {
    const title = line()?.querySelector('[data-slot="trace-title"]');
    expect(title?.previousElementSibling).toHaveAttribute('data-slot', 'trace-icon');
    expect(title?.previousElementSibling?.querySelector(`svg.lucide-${icon}`)).toBeInTheDocument();
    expect(line()?.querySelector('.animate-spin, .lucide-loader-circle')).toBeNull();
  };

  expect(line()).toHaveAttribute('data-status', 'running');
  expect(line()?.className).toContain('data-[status=running]:*:data-[slot=trace-title]:shimmer');
  expectIconBeforeTitle();

  view.update([user('Go'), assistant([part, text('Done')], 'a')], { isRunning: false });
  expect(line()).not.toHaveAttribute('data-status', 'running');
  expectIconBeforeTitle();
});
