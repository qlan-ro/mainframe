import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useProjectsStore } from '@/store/projects';
import { BotList } from '../BotList';
import { resetBotDirectories } from '../bot-directory';

const triage = { id: 'triage', name: 'Support triage', workerName: 'Team server', purpose: 'Sorts new tickets.' };
const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list } }));
vi.mock('../../shared-bots/bots', () => ({ useSharedBots: () => [triage] }));
vi.mock('../../shared-bots/use-bot-sessions', () => ({ useBotSessions: () => ({ entries: [], issues: [] }) }));
vi.mock('@assistant-ui/react', () => ({ useAuiState: () => undefined, useAui: () => ({}) }));

afterEach(() => {
  resetBotDirectories();
  useProjectsStore.setState({ projects: [] });
});

it('sets bots without a project and shared bots apart and says what they are for on focus', async () => {
  const lists: Record<string, object[]> = {
    p: [
      { id: 'home', name: 'Coordinator', coordinator: true },
      { id: 'notes', name: 'Release notes' },
    ],
    'mainframe-no-project': [
      { id: 'assistant', name: 'Personal assistant', coordinator: true },
      { id: 'finch', name: 'Finch' },
    ],
  };
  list.mockImplementation(async (_port, id: string) => ({ bots: lists[id] }));
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'atlas-web' }] as never });
  render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <SidebarProvider>
          <BotList id="p" close={vi.fn()} />
        </SidebarProvider>
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await screen.findByTestId('project-bot-mainframe-no-project-finch');
  expect(screen.getByTestId('project-bots')).toHaveTextContent(
    /^Your bots.*Coordinator.*Release notes.*No project.*Finch.*Shared bots.*Support triage.*New bot….*Bot settings$/,
  );

  fireEvent.focus(screen.getByTestId('shared-bot-open-triage'));
  await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Sorts new tickets.'));
});
