/**
 * CredentialConnect — a provider's connect flow: a pasted token for every provider, device-flow
 * sign-in on top for GitHub (`GithubDeviceConnect.test.tsx`), then a connected pill.
 */
import { expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationsGateway } from '../../data/gateway';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { CredentialConnect } from '../CredentialConnect';

function renderConnect(service: string, gateway: Partial<AutomationsGateway> = {}) {
  useAutomationsStore.setState({ credentials: [], gateway: createFakeGateway(gateway) });
  const onChange = vi.fn();
  render(
    <>
      <CredentialConnect service={service} onChange={onChange} testId="cred" />
      <ConfirmDialogHost />
    </>,
  );
  return onChange;
}

const credentials = () => useAutomationsStore.getState().credentials;

it('stores exactly the pasted token, shows the connected pill, and disconnects again', async () => {
  const user = userEvent.setup();
  const putCredential = vi.fn(async () => {});
  const deleteCredential = vi.fn(async () => {});
  const onChange = renderConnect('notion', { putCredential, deleteCredential });

  await user.click(screen.getByRole('button', { name: 'Connect Notion…' }));
  expect(screen.getByTestId('cred-save')).toHaveAttribute('aria-disabled', 'true');
  await user.type(screen.getByTestId('cred-token'), 'secret_1234');
  await user.click(screen.getByTestId('cred-save'));
  expect(putCredential).toHaveBeenCalledExactlyOnceWith('notion', 'secret_1234');
  expect(credentials()).toEqual(['notion']);
  expect(onChange).toHaveBeenLastCalledWith('notion');

  expect(screen.getByTestId('cred-connected')).toHaveTextContent('Notion');
  expect(screen.queryByTestId('cred-connect')).not.toBeInTheDocument();
  await user.click(screen.getByTestId('cred-disconnect'));
  await user.click(screen.getByTestId('cred-disconnect-confirm-confirm'));
  expect(deleteCredential).toHaveBeenCalledExactlyOnceWith('notion');
  expect(credentials()).toEqual([]);
  expect(onChange).toHaveBeenLastCalledWith(undefined);
  expect(screen.getByTestId('cred-connect')).toBeInTheDocument();
});

it.each([
  [
    'github',
    'GitHub',
    'Every automation that uses it, and GitHub task sync, will stop working there until you connect GitHub again.',
  ],
  ['notion', 'Notion', 'Every automation that uses it will stop working there until you connect Notion again.'],
])('asks before deleting the login that automations share (%s)', async (service, name, effect) => {
  const deleteCredential = vi.fn(async () => {});
  const onChange = renderConnect(service, { deleteCredential });
  act(() => useAutomationsStore.setState({ credentials: [service] }));

  await userEvent.click(screen.getByTestId('cred-disconnect'));
  const question = screen.getByRole('alertdialog', { name: 'Disconnect this service?' });
  expect(within(question).getByText(name)).toBeVisible();
  expect(question).toHaveAccessibleDescription(expect.stringContaining(effect));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(deleteCredential).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  expect(credentials()).toEqual([service]);
  expect(screen.getByTestId('cred-connected')).toBeInTheDocument();
});

it('keeps the next worker’s login of the same name when the worker is left during a disconnect', async () => {
  const before = getActiveDaemon();
  let deleted = () => {};
  const onChange = renderConnect('notion', { deleteCredential: () => new Promise((done) => (deleted = done)) });
  act(() => useAutomationsStore.setState({ credentials: ['notion'] }));
  await userEvent.click(screen.getByTestId('cred-disconnect'));
  await userEvent.click(screen.getByTestId('cred-disconnect-confirm-confirm'));
  act(() => setActiveDaemon({ ...before, id: 'studio' }));
  await act(async () => deleted());
  act(() => setActiveDaemon(before));
  expect(credentials()).toEqual(['notion']);
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  ['ado', 'Connect Azure DevOps…', /organization-scoped personal access token.*2026-03-15.*2026-12-01/],
  ['some-service', 'Connect some-service…', /^Save/],
])('%s is offered as "%s" with its own instructions, if it has any', async (service, label, text) => {
  renderConnect(service);
  await userEvent.click(screen.getByRole('button', { name: label }));
  expect(screen.getByTestId('cred-token')).toBeInTheDocument();
  expect(document.body.textContent).toMatch(text);
});

it.each([
  [false, ['Connect GitHub…']],
  // Sign-in leads, and the two labels differ so neither path reads as the other.
  [true, ['Sign in with GitHub', 'Use a personal access token…']],
])('github with device flow configured=%s offers %j', async (configured, labels) => {
  renderConnect('github', { githubDeviceFlowStatus: async () => ({ configured }) });
  await act(async () => {});
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(labels);
});
