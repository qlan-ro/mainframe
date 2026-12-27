import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SessionTitle } from '../SessionTitle';
const fake = vi.hoisted(() => ({ rename: vi.fn(), parent: vi.fn(), project: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threadListItem: { rename: fake.rename } }) }));
vi.mock('@/features/projects/bot-directory', () => ({ useOpenBot: () => fake.project }));
vi.mock('../../orchestration/use-session-items', () => ({
  useSessionItems: () => [],
  findSession: () => ({ status: 'regular', custom: { pinned: false, temporary: false, vendorSessionId: 'agent-1' } }),
}));
vi.mock('@/features/sessions/sidebar/use-row-actions', () => ({
  useRowActions: () => ({ forkAvailability: { enabled: true } }),
}));
vi.mock('@/features/session-actions/SessionActions', () => ({ SessionActions: () => null }));
vi.mock('../use-chat-header-parent-link', () => ({
  useChatHeaderParentLink: () => ({ text: 'Forked from Setup', name: 'Setup', onActivate: fake.parent }),
}));
function show() {
  render(
    <TooltipProvider>
      <SessionTitle title={{ kind: 'session', chatId: 'id', name: 'Fix', projectId: 'p', projectName: 'Project' }} />
    </TooltipProvider>,
  );
}
it.each(['click', 'contextMenu'] as const)('renames in place after a %s on the title', async (event) => {
  show();
  fireEvent[event](screen.getByTestId('chat-header-title'));
  expect(screen.queryByText('Open in Workspace')).toBeNull();
  fireEvent.click(screen.getByText('Rename'));
  const input = await screen.findByRole('textbox');
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: 'New title' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(fake.rename).toHaveBeenCalledWith('New title');
});
it('opens each session ancestor directly', () => {
  show();
  fireEvent.click(screen.getByText('Setup'));
  expect(fake.parent).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Project'));
  expect(fake.project).toHaveBeenCalledWith('p');
});

it('names the project as one in the menu of a narrow column, where the path is hidden', async () => {
  fake.project.mockClear();
  const shown = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(20);
  show();
  fireEvent.contextMenu(screen.getByTestId('chat-header-title'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open project “Project”' }));
  expect(fake.project).toHaveBeenCalledWith('p');
  shown.mockRestore();
});

it('copies the session ID from the title’s menu', async () => {
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { platform: navigator.platform, clipboard: { writeText } });
  show();
  fireEvent.contextMenu(screen.getByTestId('chat-header-title'));
  fireEvent.click(await screen.findByText('Copy Session ID'));
  expect(writeText).toHaveBeenCalledWith('agent-1');
  vi.unstubAllGlobals();
});
