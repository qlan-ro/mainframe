import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useReviewCommit } from '../use-review-commit';

const gitCommit = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
const gitUndoCommit = vi.hoisted(() => vi.fn());
const gitContinueRebase = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ gitCommit, gitUndoCommit, gitContinueRebase }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

type Panel = Parameters<typeof useReviewCommit>[0];
const onFinished = vi.fn();
const place = { onFinished, port: 31415, projectId: 'proj-1', chatId: 'chat-1', draftFolder: undefined };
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
  success: { answer: { commit: 'abc' }, said: ['Committed 2 files', { description: 'fix: the page' }] },
  error: {
    answer: new Error('hook failed'),
    said: ['Couldn’t commit “fix: the page”', { description: 'hook failed' }],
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
  act(() => result.current.commit('fix: the page\n\nWhy it broke.', 'tree-1', 2));
  expect(result.current.busy).toBe('submit');
  for (const step of steps) rerender(step);

  const { answer, said } = OUTCOMES[outcome];
  await act(async () => settle[outcome](answer));
  expect(toast[outcome]).toHaveBeenCalledExactlyOnceWith(...said);
  expect(result.current.error).toBeNull();
  expect(onFinished).not.toHaveBeenCalled();
});

it.each([
  ['info', { status: 'conflict', conflicts: ['a.ts', 'b.ts'] }, 'stopped at another conflict', 'a.ts, b.ts'],
  ['success', { status: 'success' }, 'Rebase finished', undefined],
] as const)(
  'tells in a %s toast how a rebase went after the panel closed',
  async (tone, answer, title, description) => {
    gitContinueRebase.mockResolvedValue(answer);
    const { result, rerender } = renderHook((panel: Panel) => useReviewCommit(panel), { initialProps: chat1 });
    act(() => result.current.continueRebase('tree-1'));
    rerender(closed);
    await act(async () => {});
    const [said, options] = toast[tone].mock.calls[0]!;
    expect(said).toContain(title);
    expect(options?.description).toBe(description);
    expect(toast.error).not.toHaveBeenCalled();
  },
);

it.each([
  ['takes the commit back', undefined, 'success', ['Commit undone', expect.anything()]],
  [
    'says why it stays',
    new Error('This commit is already pushed, so it stays.'),
    'error',
    ['Couldn’t undo the commit', { description: 'This commit is already pushed, so it stays.' }],
  ],
] as const)('Undo in the notice %s', async (_does, refusal, kind, said) => {
  if (refusal) gitUndoCommit.mockRejectedValueOnce(refusal);
  else gitUndoCommit.mockResolvedValueOnce(undefined);
  gitCommit.mockResolvedValue({ commit: 'abc', canUndo: true });
  const { result } = renderHook(() => useReviewCommit(chat1));
  await act(async () => result.current.commit('fix: the page', 'tree-1', 2));
  const { action } = toast.success.mock.calls[0]![1];
  expect(action.label).toBe('Undo');
  toast.success.mockClear();
  await act(async () => action.onClick());
  expect(gitUndoCommit).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'abc', 'chat-1');
  expect(toast[kind]).toHaveBeenCalledExactlyOnceWith(...said);
});
