import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { LOCAL, host, app } from './account-harness';
const cli = (provider: string, account: string) => ({ provider, installed: account !== 'missing', account });
async function setupSsh(found: ReturnType<typeof cli>[]) {
  const target = 'sam@studio';
  const providers = vi.fn(async () => found);
  const list = async () => [{ workerId: 'w', target, baseUrl: LOCAL.baseUrl }];
  Object.assign(host, { personalWorkers: { list, providers, onDisconnected: async () => () => {} } });
  await host.daemons.upsert({ id: 'ssh:w', kind: 'remote', label: 'Shed', host: target });
  return providers;
}
it.each([
  ['Codex needs sign-in · Claude Code is ready', [cli('claude', 'signed-in'), cli('codex', 'signed-out')]],
  ['Claude Code needs sign-in', [cli('claude', 'signed-out'), cli('codex', 'missing')]],
  ['No AI provider', [cli('claude', 'missing'), cli('codex', 'missing')]],
  ['Connected', [cli('claude', 'unknown'), cli('codex', 'missing')]],
])('says "%s" for the worker in use that this Mac set up, from its providers', async (word, found) => {
  const providers = await setupSsh(found);
  setActiveDaemon({ ...LOCAL, id: 'ssh:w', kind: 'remote', label: 'Shed' });
  render(app());
  await waitFor(() => expect(providers).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByTestId('worker-row-ssh:w')).toHaveTextContent(word));
});
it('checks a disconnected SSH worker only on request', async () => {
  const providers = await setupSsh([cli('codex', 'signed-out')]);
  const view = render(app());
  const row = await screen.findByTestId('worker-row-ssh:w');
  expect(row).toHaveTextContent('Not checked');
  expect(providers).not.toHaveBeenCalled();
  fireEvent.click(within(row).getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(row).toHaveTextContent('Codex needs sign-in'));
  view.unmount();
  render(app());
  const offline = await screen.findByTestId('worker-row-ssh:w');
  expect(offline).toHaveTextContent(/Last answered.*Last known providers · Codex/);
  providers.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(within(offline).getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(offline).toHaveTextContent(/Offline.*Last known providers · Codex/));
  expect(offline).not.toHaveTextContent('needs sign-in');
});
