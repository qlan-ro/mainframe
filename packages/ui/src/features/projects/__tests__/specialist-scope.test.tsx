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

it('offers a specialist in an already open second project only when explicitly made personal', async () => {
  const close = vi.fn();
  fake.list.mockResolvedValue({ ...directory, bots: [] });
  fake.create.mockImplementation(async (_port, _id, input) => {
    const made = { ...bot, ...input, id: 'finch' };
    if (input.personal) fake.list.mockResolvedValue({ ...directory, bots: [{ ...made, id: 'studio-finch' }] });
    return made;
  });
  render(
    <DaemonPortProvider port={42231}>
      <OtherProject />
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  await screen.findByText('No bots');
  fireEvent.change(screen.getByTestId('bot-name'), { target: { value: 'Finch' } });
  const scope = screen.getByRole('combobox', { name: 'Available in' });
  expect(scope).toHaveTextContent('This project');
  fireEvent.keyDown(scope, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'All my projects' }));
  fireEvent.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(screen.getByTestId('studio')).toHaveTextContent('Finch'));
  expect(close).toHaveBeenCalledOnce();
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
