import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, it, expect, vi, afterEach } from 'vitest';
import { connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { resetHostForTesting } from '@/lib/host';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { CredentialsPane } from '../CredentialsPane';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

afterEach(() => {
  vi.unstubAllGlobals();
  resetHostForTesting();
});

const githubKey = () => credential({ name: 'github', id: 'github', purpose: 'automation' });

/** Asks to remove the GitHub key of worker A, where another worker has one too. */
async function askOnFirstWorker() {
  const [a, b] = [new FakeWorker(), new FakeWorker()];
  for (const worker of [a, b]) worker.credentials = [githubKey()];
  connect(a);
  const page = render(<CredentialsPane port={1} />);
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('automation-key-github-menu'));
  await user.click(screen.getByTestId('automation-key-github-remove'));
  /** The session that was still opening on B arrives, and the page of A goes. */
  const arrive = () =>
    act(async () => {
      page.unmount();
      connect(b, { id: 'studio' });
      useAutomationsStore.setState({ credentials: ['github'] });
    });
  return { a, b, arrive, confirm: await screen.findByTestId('credentials-remove-confirm') };
}

it('closes the question about a key when another worker opens, and removes nothing there', async () => {
  const { a, b, arrive, confirm } = await askOnFirstWorker();
  await arrive();
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect([a, b].map((worker) => worker.credentials.length)).toEqual([1, 1]);
});

it('leaves the keys of the next worker alone when a removal ends late', async () => {
  const { a, b, arrive, confirm } = await askOnFirstWorker();
  let finish!: () => void;
  const held = new Promise<void>((done) => (finish = done));
  const answer = a.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => held.then(() => answer(url, init)));
  fireEvent.click(confirm);
  await arrive();
  await act(async () => finish());
  await waitFor(() => expect(a.credentials).toEqual([]));
  expect(b.credentials).toHaveLength(1);
  expect(useAutomationsStore.getState().credentials).toEqual(['github']);
});

it('lists nested automation uses and removes an unused key without changing the others', async () => {
  const worker = new FakeWorker();
  worker.credentials = ['github', 'notion'].map((name) => credential({ name, id: name, purpose: 'automation' }));
  worker.automations = [
    {
      name: 'Weekly digest',
      definition: { steps: [{ kind: 'parallel', branches: [[{ kind: 'run_action', credential: 'github' }]] }] },
    },
  ];
  connect(worker);
  render(<CredentialsPane port={1} />);
  expect(await screen.findByText(/Weekly digest/)).toBeVisible();
  expect(screen.getByText(/No automation uses it/)).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByTestId('automation-key-notion-menu'));
  await user.click(screen.getByTestId('automation-key-notion-remove'));
  fireEvent.click(await screen.findByTestId('credentials-remove-confirm'));
  await waitFor(() => expect(screen.queryByText('Notion')).toBeNull());
  expect(screen.getByText('GitHub')).toBeVisible();
  expect(worker.credentials.map((c) => c.name)).toEqual(['github']);
});
