import { expect, it, vi } from 'vitest';
import { watchResumedAgent } from '../resumed-agent-refresh';
import type { RequestPage } from '../subagent-history-store';

it('shares one poll and stops when the final running viewer leaves', () => {
  vi.useFakeTimers();
  const request = vi.fn<RequestPage>().mockResolvedValue({ hasMore: false, updates: [] });
  const card = vi.fn((page: RequestPage) => void page());
  const tab = vi.fn((page: RequestPage) => void page());
  const closeCard = watchResumedAgent('agent', request, card);
  const settleTab = watchResumedAgent('agent', request, tab);
  try {
    vi.advanceTimersByTime(2_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(card).toHaveBeenCalledTimes(1);
    expect(tab).toHaveBeenCalledTimes(1);
    closeCard();
    vi.advanceTimersByTime(2_000);
    expect(card).toHaveBeenCalledTimes(1);
    expect(tab).toHaveBeenCalledTimes(2);
    settleTab();
    vi.advanceTimersByTime(2_000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    closeCard();
    settleTab();
    vi.useRealTimers();
  }
});
