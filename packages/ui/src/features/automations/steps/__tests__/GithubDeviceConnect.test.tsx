/** GithubDeviceConnect — GitHub's device flow: show the code, poll at the daemon's interval, then settle. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { GithubDevicePollResult } from '@/lib/api/automations';
import { ApiRequestError } from '@/lib/api/http';
import { getHost } from '@/lib/host';
import type { AutomationsGateway } from '../../data/gateway';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { GithubDeviceConnect } from '../GithubDeviceConnect';

const openExternal = vi.spyOn(getHost().shell, 'openExternal').mockResolvedValue();

const START = {
  deviceCode: 'dc-1',
  userCode: 'WDJB-MJHT',
  verificationUri: 'https://github.com/login/device',
  interval: 5,
  expiresIn: 900,
};

const advance = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));

/** Renders, clicks "Sign in", and lets the start call resolve. */
async function startFlow(
  poll: GithubDevicePollResult,
  startGithubDeviceFlow: AutomationsGateway['startGithubDeviceFlow'] = async () => START,
  reactStrictMode = false,
) {
  const pollGithubDeviceFlow = vi.fn(async (): Promise<GithubDevicePollResult> => ({ status: 'pending' }));
  pollGithubDeviceFlow.mockResolvedValueOnce(poll);
  useAutomationsStore.setState({
    credentials: [],
    gateway: createFakeGateway({ startGithubDeviceFlow, pollGithubDeviceFlow }),
  });
  const onChange = vi.fn();
  const { rerender } = render(<GithubDeviceConnect onChange={onChange} testId="gh" />, { reactStrictMode });
  fireEvent.click(screen.getByTestId('gh-connect'));
  await advance(0);
  return { onChange, pollGithubDeviceFlow, rerender };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('shows the code, and one click copies it and opens GitHub in the system browser', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await startFlow({ status: 'pending' });
  expect(screen.getByTestId('gh-code')).toHaveTextContent('WDJB-MJHT');

  fireEvent.click(screen.getByTestId('gh-open'));
  await advance(0);

  // It must use the app's opener: an anchor would have the user type GitHub credentials in our webview.
  expect(writeText).toHaveBeenCalledWith('WDJB-MJHT');
  expect(vi.mocked(openExternal)).toHaveBeenCalledWith('https://github.com/login/device');
});

it.each<[GithubDevicePollResult, number]>([
  [{ status: 'pending' }, 5],
  [{ status: 'slow_down', interval: 20 }, 20],
  [{ status: 'slow_down' }, 10],
])('after %j it polls again in %i seconds', async (poll, next) => {
  const { pollGithubDeviceFlow } = await startFlow(poll);
  await advance(4.9);
  expect(pollGithubDeviceFlow).not.toHaveBeenCalled();
  await advance(0.1);
  expect(pollGithubDeviceFlow).toHaveBeenCalledExactlyOnceWith('dc-1');
  await advance(next - 0.1);
  expect(pollGithubDeviceFlow).toHaveBeenCalledTimes(1);
  await advance(0.1);
  expect(pollGithubDeviceFlow).toHaveBeenCalledTimes(2);
});

it('stores the github credential and reports it once connected', async () => {
  const { onChange } = await startFlow({ status: 'connected' });
  await advance(5);
  expect(useAutomationsStore.getState().credentials).toEqual(['github']);
  expect(onChange).toHaveBeenCalledExactlyOnceWith('github');
});

it.each<[GithubDevicePollResult, string]>([
  [{ status: 'expired' }, 'The code expired before it was entered.'],
  [{ status: 'denied' }, 'The GitHub connection was cancelled.'],
  [{ status: 'error', message: 'incorrect_device_code' }, 'incorrect_device_code'],
])('on %j it says "%s", and a retry starts over', async (poll, message) => {
  await startFlow(poll);
  await advance(5);
  expect(screen.getByTestId('gh-status').textContent).toBe(message);
  fireEvent.click(screen.getByTestId('gh-retry'));
  await advance(0);
  expect(screen.getByTestId('gh-code')).toBeInTheDocument();
});

it('points at the token field below when the daemon has no GitHub App client ID', async () => {
  await startFlow({ status: 'pending' }, async () => {
    throw new ApiRequestError('not configured', [], 501);
  });
  expect(screen.getByTestId('gh-unavailable').textContent).toBe(
    "Signing in with GitHub isn't available yetUse the personal access token below instead.",
  );
});

it('shows the approval code after Strict Mode replays mount effects', async () => {
  await startFlow({ status: 'pending' }, undefined, true);
  expect(screen.getByTestId('gh-code')).toHaveTextContent(START.userCode);
});

it('applies approval to the latest automation draft', async () => {
  const { rerender, onChange } = await startFlow({ status: 'connected' });
  const edited = vi.fn();
  rerender(<GithubDeviceConnect onChange={edited} testId="gh" />);
  await advance(5);
  expect(edited).toHaveBeenCalledExactlyOnceWith('github');
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  new TypeError('offline'),
  ...[502, 503, 504, 530].map((status) => new ApiRequestError('gateway', [], status)),
])('keeps the code and slower interval across a network drop (%s)', async (error) => {
  const { pollGithubDeviceFlow, onChange } = await startFlow({ status: 'slow_down', interval: 10 });
  pollGithubDeviceFlow.mockRejectedValueOnce(error).mockResolvedValueOnce({ status: 'connected' });
  await advance(24.9);
  expect(screen.getByTestId('gh-code')).toHaveTextContent(START.userCode);
  expect(onChange).not.toHaveBeenCalled();
  await advance(0.1);
  expect(onChange).toHaveBeenCalledExactlyOnceWith('github');
});

it('expires locally while offline without polling past the deadline', async () => {
  const { pollGithubDeviceFlow } = await startFlow({ status: 'pending' }, async () => ({ ...START, expiresIn: 12 }));
  pollGithubDeviceFlow.mockRejectedValue(new TypeError('offline'));
  await advance(12);
  expect(screen.getByTestId('gh-status')).toHaveTextContent('The code expired');
  await advance(10);
  expect(pollGithubDeviceFlow).toHaveBeenCalledTimes(2);
});
