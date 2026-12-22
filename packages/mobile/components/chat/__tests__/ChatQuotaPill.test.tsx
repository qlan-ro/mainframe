import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

import { ChatQuotaPill } from '../ChatQuotaPill';
import { applyProviderQuota, resetQuota } from '../../../store/quota';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const quota = (usedPercent: number) => ({
  status: 'ok' as const,
  observedAt: NOW,
  modelWindows: [],
  session: { kind: 'session' as const, usedPercent, resetsAt: NOW + HOUR + 5 * 60_000 },
});

beforeEach(() => {
  resetQuota();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('ChatQuotaPill', () => {
  it('stays hidden while the provider is well under its limit', () => {
    applyProviderQuota('claude', quota(40));
    const { queryByTestId } = render(<ChatQuotaPill adapterId="claude" />);
    expect(queryByTestId('chat-quota-pill')).toBeNull();
  });

  it('warns once the chat provider crosses 75%', () => {
    applyProviderQuota('claude', quota(82.4));
    const { getByTestId } = render(<ChatQuotaPill adapterId="claude" />);
    expect(getByTestId('chat-quota-pill').textContent).toBe('5h 82% · resets 1h 5m');
  });

  it("ignores another provider's quota", () => {
    applyProviderQuota('codex', quota(95));
    const { queryByTestId } = render(<ChatQuotaPill adapterId="claude" />);
    expect(queryByTestId('chat-quota-pill')).toBeNull();
  });

  it('names the affected Google pool when its weekly limit is tight', () => {
    applyProviderQuota('agy', {
      ...quota(12),
      modelWindows: [{ kind: 'weekly-model', label: 'Claude & GPT', usedPercent: 94, resetsAt: null }],
    });
    const { getByTestId } = render(<ChatQuotaPill adapterId="agy" />);
    expect(getByTestId('chat-quota-pill').textContent).toBe('Weekly · Claude & GPT 94%');
  });

  it('renders nothing without an adapter', () => {
    const { queryByTestId } = render(<ChatQuotaPill adapterId={undefined} />);
    expect(queryByTestId('chat-quota-pill')).toBeNull();
  });
});
