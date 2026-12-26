import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useProjectsStore } from '@/store/projects';
import { BotList } from '../BotList';
import { resetBotDirectories } from '../bot-directory';
import { useProjectSettings } from '../project-settings-store';

const triage = { id: 'triage', name: 'Support triage', workerName: 'Team server', purpose: 'Sorts new tickets.' };
const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list } }));
vi.mock('../../shared-bots/bots', () => ({ useSharedBots: () => [triage] }));
vi.mock('../../shared-bots/use-bot-sessions', () => ({ useBotSessions: () => ({ entries: [], issues: [] }) }));
vi.mock('@assistant-ui/react', () => ({ useAuiState: () => undefined, useAui: () => ({}) }));

afterEach(() => {
  resetBotDirectories();
  useProjectsStore.setState({ projects: [] });
  useProjectSettings.setState({ projectId: undefined, tab: 'general' });
});

it('sets shared bots apart, says what they are for on focus, and opens the project’s bot settings', async () => {
  list.mockResolvedValue({ bots: [{ id: 'notes', name: 'Release notes', personal: true }] });
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'atlas-web' }] as never });
  const close = vi.fn();
  render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <SidebarProvider>
          <BotList id="p" close={close} />
        </SidebarProvider>
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  expect(await screen.findByTestId('project-bot-p-notes')).toHaveTextContent('Release notesIn all projects');
  expect(screen.getByTestId('project-bots')).toHaveTextContent(
    /Your bots.*Release notes.*Shared bots.*Support triage.*Bot settings/,
  );

  fireEvent.focus(screen.getByTestId('shared-bot-open-triage'));
  await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Sorts new tickets.'));

  fireEvent.click(screen.getByTestId('project-bots-settings-p'));
  expect(useProjectSettings.getState()).toMatchObject({ projectId: 'p', tab: 'bots' });
  expect(close).toHaveBeenCalledOnce();
});
