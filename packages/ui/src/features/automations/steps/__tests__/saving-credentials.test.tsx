/** Saving a token on a computer whose keychain is missing or locked. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GithubDevicePollResult } from '@/lib/api/automations';
import { credentialsApi } from '@/lib/api/credentials';
import { ApiRequestError } from '@/lib/api/http';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { WebhookConnection } from '../../webhook/WebhookConnection';
import type { AutomationSummary, WebhookRegistration, WebhookTrigger } from '../../contract';
import { GithubDeviceConnect } from '../GithubDeviceConnect';
import { TokenCredentialField } from '../TokenCredentialField';

const refusal = (code: string) => new ApiRequestError('refused', [], 409, code);
const START = {
  deviceCode: 'dc-1',
  userCode: 'AB-CD',
  verificationUri: 'https://github.com',
  interval: 5,
  expiresIn: 900,
};

let accept: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  accept = vi.spyOn(credentialsApi, 'acceptPlaintext').mockResolvedValue({} as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function enterToken(putCredential: () => Promise<void>) {
  useAutomationsStore.setState({ credentials: [], gateway: createFakeGateway({ putCredential }) });
  const onChange = vi.fn();
  render(<TokenCredentialField service="notion" onChange={onChange} testId="notion" />);
  fireEvent.click(screen.getByTestId('notion-connect'));
  fireEvent.change(screen.getByTestId('notion-token'), { target: { value: 'token' } });
  fireEvent.click(screen.getByTestId('notion-save'));
  return onChange;
}

it('saves in the file only after the person accepts it', async () => {
  const put = vi.fn<() => Promise<void>>().mockRejectedValueOnce(refusal('plaintext_not_accepted')).mockResolvedValue();
  const onChange = enterToken(put);
  expect(await screen.findByTestId('plaintext-consent')).toHaveTextContent('isn’t encrypted');
  expect(accept).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('plaintext-consent-confirm'));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith('notion'));
  expect(accept).toHaveBeenCalledExactlyOnceWith(true);
  expect(put).toHaveBeenCalledTimes(2);
});

it.each([true, false])('arms a webhook only once the person accepts the file (accepted: %s)', async (accepted) => {
  const trigger: WebhookTrigger = { id: 't1', kind: 'webhook', hookId: 'hook-1' };
  const registration = { hookId: 'hook-1', url: 'http://127.0.0.1/hook-1', lastDeliveryAt: null };
  const registerWebhook = vi
    .fn<() => Promise<WebhookRegistration>>()
    .mockRejectedValueOnce(refusal('plaintext_not_accepted'))
    .mockResolvedValue(registration);
  const saved = { id: 'auto-1', definition: { triggers: [trigger], steps: [] } } as unknown as AutomationSummary;
  useAutomationsStore.setState({
    gateway: createFakeGateway({ registerWebhook, getAutomation: async () => saved }),
  });
  render(<WebhookConnection automationId="auto-1" triggerId="t1" testId="hook" />);
  fireEvent.click(await screen.findByTestId('hook-retry'));
  fireEvent.click(await screen.findByTestId(`plaintext-consent-${accepted ? 'confirm' : 'cancel'}`));
  expect(await screen.findByTestId(accepted ? 'hook-url' : 'hook-retry')).toBeInTheDocument();
  expect(registerWebhook).toHaveBeenCalledTimes(accepted ? 2 : 1);
  expect(accept).toHaveBeenCalledTimes(accepted ? 1 : 0);
});

it('saves nothing when the person refuses the file, and keeps the typed token', async () => {
  const put = vi.fn<() => Promise<void>>().mockRejectedValue(refusal('plaintext_not_accepted'));
  const onChange = enterToken(put);
  fireEvent.click(await screen.findByTestId('plaintext-consent-cancel'));
  await waitFor(() => expect(screen.getByTestId('notion-save')).toBeEnabled());
  expect(accept).not.toHaveBeenCalled();
  expect(put).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByTestId('notion-token')).toHaveValue('token');
});

it('saves a GitHub sign-in with the same code once the keychain is unlocked', async () => {
  vi.useFakeTimers();
  const poll = vi
    .fn<(code: string) => Promise<GithubDevicePollResult>>()
    .mockRejectedValueOnce(refusal('keychain_locked'))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValue({ status: 'connected' });
  const startGithubDeviceFlow = vi.fn(async () => START);
  useAutomationsStore.setState({
    credentials: [],
    gateway: createFakeGateway({ startGithubDeviceFlow, pollGithubDeviceFlow: poll }),
  });
  const onChange = vi.fn();
  render(<GithubDeviceConnect onChange={onChange} testId="gh" />);
  fireEvent.click(screen.getByTestId('gh-connect'));
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByTestId('gh-status')).toHaveTextContent('Unlock it, then try again.');

  await act(() => vi.advanceTimersByTimeAsync(START.expiresIn * 1000));
  fireEvent.click(screen.getByTestId('gh-save-again'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByTestId('gh-status')).toHaveTextContent('didn’t answer');
  fireEvent.click(screen.getByTestId('gh-save-again'));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(poll.mock.calls).toEqual([['dc-1'], ['dc-1'], ['dc-1']]);
  expect(startGithubDeviceFlow).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('github');
});
