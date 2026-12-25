import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useReviewCommit } from '../use-review-commit';

const gitCommit = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/api/git', () => ({ gitCommit }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

type Panel = Parameters<typeof useReviewCommit>[0];
const place = { port: 31415, projectId: 'proj-1', chatId: 'chat-1', draftFolder: undefined };
const chat1: Panel = { ...place, session: 'one', open: true };
const chat2: Panel = { ...chat1, session: 'two', chatId: 'chat-2' };
const closed: Panel = { ...chat1, open: false };

let settle: Record<'success' | 'error', (value: unknown) => void>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  gitCommit.mockReturnValue(new Promise((success, error) => (settle = { success, error })));
});

const OUTCOMES = {
  success: { answer: { commit: 'abc' }, said: ['Committed “fix: the page”'] },
  error: {
    answer: new Error('hook failed'),
    said: ['Could not commit “fix: the page”', { description: 'hook failed' }],
  },
};

it.each<[keyof typeof OUTCOMES, string, Panel[]]>([
  ['error', 'closing the panel', [closed]],
  ['success', 'opening it again', [closed, chat1]],
  ['success', 'opening it in another session', [closed, chat2]],
  ['error', 'opening it in another session', [closed, chat2]],
  ['success', 'switching the session under it', [chat2]],
])('tells the %s of a commit in a toast, not in the panel, after %s', async (outcome, _after, steps) => {
  const { result, rerender } = renderHook((panel: Panel) => useReviewCommit(panel), { initialProps: chat1 });
  act(() => void result.current.commit('fix: the page\n\nWhy it broke.', { fileCount: 2, totalLines: 25 }));
  expect(result.current.committing).toBe(true);
  for (const step of steps) rerender(step);

  const { answer, said } = OUTCOMES[outcome];
  await act(async () => settle[outcome](answer));
  expect(toast[outcome]).toHaveBeenCalledExactlyOnceWith(...said);
  expect(result.current).toMatchObject({ committed: null, error: null });
});
