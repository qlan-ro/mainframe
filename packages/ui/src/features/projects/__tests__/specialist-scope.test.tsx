import { bot, directory, fake } from './home-harness';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { NewBotDialog } from '../NewBotDialog';
import { resetBotDirectories, useBotDirectory } from '../bot-directory';

vi.mock('@/store/adapters', async (original) => ({
  ...(await original<typeof import('@/store/adapters')>()),
  useAdapters: () => [{ id: 'codex', name: 'Codex', installed: true }],
}));

function OtherProject() {
  const { data } = useBotDirectory('studio');
  return <div data-testid="studio">{data && (data.bots.map((b) => b.name).join(', ') || 'No bots')}</div>;
}

afterEach(() => {
  cleanup();
  resetBotDirectories();
});

it('creates a bot without a project when asked to, and adds it to no project', async () => {
  const close = vi.fn();
  fake.list.mockResolvedValue({ ...directory, bots: [] });
  fake.create.mockImplementation(async (_port, _id, input) => {
    return { ...bot, ...input, id: 'finch' };
  });
  render(
    <DaemonPortProvider port={42231}>
      <OtherProject />
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  await screen.findByText('No bots');
  fireEvent.change(screen.getByTestId('bot-name'), { target: { value: 'Finch' } });
  fireEvent.click(screen.getByTestId('bot-setup'));
  expect(screen.getByRole('radio', { name: 'This project' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'No project' }));
  fireEvent.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const input = expect.objectContaining({ name: 'Finch' });
  expect(fake.create).toHaveBeenCalledWith(42231, 'mainframe-no-project', input);
  expect(screen.getByTestId('studio')).toHaveTextContent('No bots');
});

it('dismisses the private draft when the active worker changes', () => {
  const first = getActiveDaemon();
  const close = vi.fn();
  render(
    <DaemonPortProvider port={42231}>
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  try {
    fireEvent.change(screen.getByTestId('bot-instructions'), { target: { value: 'Local preferences' } });
    act(() =>
      setActiveDaemon({ ...first, id: 'other', kind: 'remote', baseUrl: 'https://studio.example', token: 'test' }),
    );
    expect(close).toHaveBeenCalledOnce();
  } finally {
    cleanup();
    setActiveDaemon(first);
  }
});
