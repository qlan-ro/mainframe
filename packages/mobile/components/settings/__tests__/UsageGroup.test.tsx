import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('react-native-reanimated', () => ({
  default: {
    View: ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
      React.createElement('div', { 'data-testid': testID }, children),
  },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
const refreshProviderQuota = vi.fn();
vi.mock('../../../lib/api', () => ({ refreshProviderQuota: (...a: unknown[]) => refreshProviderQuota(...a) }));

import { UsageGroup } from '../UsageGroup';
import { useToastStore } from '../../../store/toast';
import { applyProviderQuota, resetQuota } from '../../../store/quota';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

beforeEach(() => {
  resetQuota();
  refreshProviderQuota.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('UsageGroup', () => {
  it('renders nothing before any quota is known', () => {
    const { queryByTestId } = render(<UsageGroup />);
    expect(queryByTestId('settings-usage-group')).toBeNull();
  });

  it('lists each window with percent and reset countdown', () => {
    applyProviderQuota('claude', {
      status: 'ok',
      observedAt: NOW - 3 * 60_000,
      modelWindows: [],
      session: { kind: 'session', usedPercent: 41.6, resetsAt: NOW + 2 * HOUR + 10 * 60_000 },
      weekly: { kind: 'weekly', usedPercent: 80, resetsAt: NOW + 50 * HOUR },
    });
    const { getByTestId } = render(<UsageGroup />);
    expect(getByTestId('settings-usage-window-claude-session:').textContent).toBe('5-hour42%  ·  resets 2h 10m');
    expect(getByTestId('settings-usage-window-claude-weekly:').textContent).toBe('Weekly80%  ·  resets 2d 2h');
    expect(getByTestId('settings-usage-freshness-claude').textContent).toBe('3m ago');
  });

  it('marks a provider with no trustworthy window as unknown', () => {
    applyProviderQuota('claude', {
      status: 'ok',
      observedAt: NOW - HOUR,
      modelWindows: [],
      session: { kind: 'session', usedPercent: 90, resetsAt: NOW - 1 },
    });
    const { getByTestId } = render(<UsageGroup />);
    expect(getByTestId('settings-usage-unknown-claude').textContent).toContain('Quota unknown');
    expect(getByTestId('settings-usage-unknown-codex').textContent).toContain('Quota unknown');
  });

  it('says when no provider answered a refresh', async () => {
    applyProviderQuota('claude', { status: 'ok', observedAt: NOW, modelWindows: [] });
    refreshProviderQuota.mockRejectedValue(new Error('offline'));
    const { getByTestId } = render(<UsageGroup />);
    fireEvent.click(getByTestId('settings-usage-refresh'));
    await waitFor(() => expect(useToastStore.getState().message).toBe('Couldn’t refresh usage'));
  });

  it('refresh pulls every provider and shows the new numbers', async () => {
    applyProviderQuota('claude', {
      status: 'ok',
      observedAt: NOW - 1000,
      modelWindows: [],
      weekly: { kind: 'weekly', usedPercent: 10, resetsAt: NOW + HOUR },
    });
    refreshProviderQuota.mockImplementation(async (id: string) =>
      id === 'claude'
        ? {
            status: 'ok',
            observedAt: NOW,
            modelWindows: [],
            weekly: { kind: 'weekly', usedPercent: 35, resetsAt: NOW + HOUR },
          }
        : null,
    );
    const { getByTestId } = render(<UsageGroup />);
    fireEvent.click(getByTestId('settings-usage-refresh'));
    await waitFor(() => expect(getByTestId('settings-usage-window-claude-weekly:').textContent).toContain('35%'));
    expect(refreshProviderQuota).toHaveBeenCalledWith('claude');
    expect(refreshProviderQuota).toHaveBeenCalledWith('codex');
    expect(refreshProviderQuota).toHaveBeenCalledWith('agy');
  });
});

it('distinguishes Google model pools with the same reset windows', () => {
  applyProviderQuota('agy', {
    status: 'ok',
    observedAt: NOW,
    session: { kind: 'session', label: 'Gemini', usedPercent: 33, resetsAt: null },
    modelWindows: [
      { kind: 'session', label: 'Claude & GPT', usedPercent: 90, resetsAt: null },
      { kind: 'weekly-model', label: 'Claude & GPT', usedPercent: 1, resetsAt: null },
    ],
  });
  const { getByTestId } = render(<UsageGroup />);
  const google = getByTestId('settings-usage-provider-agy');
  expect(google.textContent).toContain('5-hour · Gemini33%');
  expect(google.textContent).toContain('5-hour · Claude & GPT90%');
  expect(google.textContent).toContain('Weekly · Claude & GPT1%');
});
