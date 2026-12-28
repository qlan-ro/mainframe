/** What a setup tells the person while its window is closed. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { resetHostForTesting } from '@/lib/host';
import {
  fakeNetwork,
  fakeServer,
  nativeError,
  press,
  renderWizard,
  reset,
  stepState,
  STUDIO,
  type User,
} from './fixture';
import { runSetup } from '../run-setup';
import { saveSetup } from '../setups';
import { UnfinishedSetups } from '../UnfinishedSetups';
import { closeWorkerSetup } from '../view';
import { SetupWizard } from '../WorkerSetupHost';

vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({ useOpenNewThreadDraft: () => vi.fn() }));

beforeAll(async () => void (await SetupWizard.load()));
beforeEach(() => {
  localStorage.clear();
  fakeNetwork();
});
afterEach(() => {
  act(() => void toast.dismiss());
  reset();
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

const notices = () =>
  [...document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"]) [data-title]')].map(
    (title) => title.textContent,
  );

/** Starts a setup, holds its install and closes the window meanwhile. */
async function closeDuringInstall(user: User, workers: ReturnType<typeof fakeServer>['workers']) {
  let settle!: (error?: unknown) => void;
  workers.install.mockImplementationOnce(
    () => new Promise((yes, no) => (settle = (error) => (error ? no(error) : yes()))),
  );
  render(<Toaster />);
  await user.type(screen.getByLabelText('Server'), 'dev@box');
  await user.type(screen.getByLabelText(/Name/), 'Build box');
  await press(user, 'Set up worker');
  await waitFor(() => expect(stepState('install')).toBe('running'));
  await press(user, 'Continue in background');
  return (error?: unknown) => act(async () => settle(error));
}

it('says that a running setup goes on when its window closes, and shows it again', async () => {
  const { workers } = fakeServer();
  const user = renderWizard();
  await closeDuringInstall(user, workers);
  await waitFor(() => expect(notices()).toEqual(['Build box is still being set up']));
  expect(screen.getByText('Setup goes on in Account and workers.')).toBeInTheDocument();
  await press(user, 'Show');
  expect(stepState('install')).toBe('running');
});

it.each([
  ['a step fails', nativeError, 'Build box setup stopped', 'install', 'failed'],
  ['it needs a sign-in', undefined, 'Build box needs you to sign in', 'signin', 'waiting'],
])('calls the person back when %s, until they open the setup', async (_name, error, notice, step, state) => {
  const { workers, accounts } = fakeServer();
  accounts.codex = { ...accounts.codex, account: 'signed-out' };
  const user = renderWizard();
  const settle = await closeDuringInstall(user, workers);
  await settle(error);
  await waitFor(() => expect(notices()).toEqual([notice]));
  await press(user, 'Show');
  expect(stepState(step)).toBe(state);
  await waitFor(() => expect(notices()).toEqual([]));
});

it('takes the call back once the setup goes on by itself', async () => {
  const { workers } = fakeServer();
  const user = renderWizard();
  const settle = await closeDuringInstall(user, workers);
  await settle(nativeError);
  await waitFor(() => expect(notices()).toEqual(['Build box setup stopped']));
  const [{ id }] = JSON.parse(localStorage.getItem('mf:worker-setups')!) as [{ id: string }];
  await act(() => runSetup(id));
  await waitFor(() => expect(notices()).toEqual(['Build box is ready']));
});

it('lists only personal workers’ setups under Personal workers', () => {
  const setup = { requestId: 'r', projectWide: false, providers: [], done: [], target: 'dev@box' };
  const project = { id: 'studio', membershipId: STUDIO.membershipId, name: 'Studio', accountId: 'u1' };
  act(() => {
    closeWorkerSetup();
    saveSetup({ ...setup, id: 'mine', name: 'My box' });
    saveSetup({ ...setup, id: 'shared', name: 'Team box', project });
  });
  render(<UnfinishedSetups />);
  expect(screen.getByText('My box')).toBeVisible();
  expect(screen.queryByText('Team box')).toBeNull();
});
