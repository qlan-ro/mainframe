import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => true }));
const api = vi.hoisted(() => ({
  getAutomationRun: vi.fn(),
  getAutomation: vi.fn(),
  listAutomationActions: vi.fn(),
  startAutomationRun: vi.fn(),
  cancelAutomationRun: vi.fn(),
}));
vi.mock('expo-router', () => ({ router: nav, useLocalSearchParams: () => ({ runId: 'r' }) }));
vi.mock('../../../lib/api', () => ({ ...api, ApiRequestError: class extends Error {} }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: unknown }) => children }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import RunScreen from '../../../app/run/[runId]';

const show = (status: 'failed' | 'running') => {
  const run = { id: 'r', automationId: 'a', status, startedAt: 10, finishedAt: null, error: null };
  const timeline = [{ stepRef: 's', stepId: 's', kind: 'ask_agent', status, chatId: 'c' }];
  api.getAutomationRun.mockResolvedValue({ run, timeline });
  render(<RunScreen />);
};

beforeEach(() => {
  vi.clearAllMocks();
  const definition = { steps: [{ id: 's', kind: 'ask_agent' }] };
  api.getAutomation.mockResolvedValue({ id: 'a', name: 'Nightly update', projectId: null, updatedAt: 1, definition });
  api.listAutomationActions.mockRejectedValue(new Error('offline'));
  api.startAutomationRun.mockResolvedValue({ id: 'r2' });
  api.cancelAutomationRun.mockResolvedValue(undefined);
});

it('opens the session of a step and starts the automation again', async () => {
  show('failed');
  fireEvent.click(await screen.findByTestId('run-step-s'));
  expect(nav.push).toHaveBeenCalledWith('/chat/c');
  fireEvent.click(screen.getByTestId('run-now'));
  await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/run/r2'));
  expect(api.startAutomationRun).toHaveBeenCalledWith('a');
});

it('stops a run that goes on, and offers no second one', async () => {
  show('running');
  fireEvent.click(await screen.findByTestId('run-stop'));
  expect(api.cancelAutomationRun).toHaveBeenCalledWith('r');
  expect(screen.queryByTestId('run-now')).toBeNull();
  await waitFor(() => expect(api.getAutomationRun).toHaveBeenCalledTimes(2));
});
