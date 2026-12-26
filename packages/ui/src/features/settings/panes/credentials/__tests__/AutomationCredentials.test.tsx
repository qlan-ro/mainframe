import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, it, expect, vi, afterEach } from 'vitest';
import { connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { resetHostForTesting } from '@/lib/host';
import { CredentialsPane } from '../CredentialsPane';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

afterEach(() => {
  vi.unstubAllGlobals();
  resetHostForTesting();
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
