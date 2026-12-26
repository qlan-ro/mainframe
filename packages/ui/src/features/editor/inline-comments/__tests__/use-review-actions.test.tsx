// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useReviewActions } from '../use-review-actions';
import type { FileNote } from '../use-file-notes';

const mockSendReview = vi.fn();
vi.mock('../use-send-review', () => ({ useSendReview: () => mockSendReview }));

const toast = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

const notes: FileNote[] = [
  { id: 'n1', startLine: 1, endLine: 1, lineContent: 'a', text: 'one' },
  { id: 'n2', startLine: 2, endLine: 2, lineContent: 'b', text: 'two' },
] as FileNote[];

function setup(filePath: string | undefined, drafts: Record<string, string> = {}) {
  const deleteNote = vi.fn();
  const { result } = renderHook(() => useReviewActions({ filePath, model: { notes, drafts, deleteNote } }));
  return { result, deleteNote };
}

describe('useReviewActions — submit skips', () => {
  it.each<{ name: string; filePath: string | undefined; drafts: Record<string, string>; warns: boolean }>([
    { name: 'there is no file path', filePath: undefined, drafts: {}, warns: true },
    { name: 'every note is blank', filePath: 'a.ts', drafts: { n1: ' ', n2: '' }, warns: false },
  ])('sends nothing and keeps every note when $name', async ({ filePath, drafts, warns }) => {
    vi.clearAllMocks();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result, deleteNote } = setup(filePath, drafts);
    await act(() => result.current.handleSubmitReview());
    expect(mockSendReview).not.toHaveBeenCalled();
    expect(deleteNote).not.toHaveBeenCalled();
    expect(warn.mock.calls.length > 0).toBe(warns);
    warn.mockRestore();
  });
});

describe.each([
  ['submit all', (r: ReturnType<typeof setup>['result']) => r.current.handleSubmitReview(), 2],
  ['send one', (r: ReturnType<typeof setup>['result']) => r.current.handleSendOne('n1'), 1],
])('useReviewActions — %s', (_name, run, cleared) => {
  beforeEach(() => vi.clearAllMocks());

  it('clears the notes the unsent message has taken over', async () => {
    mockSendReview.mockResolvedValue('held');
    const { result, deleteNote } = setup('a.ts');
    await act(() => run(result));
    expect(deleteNote).toHaveBeenCalledTimes(cleared);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('keeps notes and shows an error toast on rejection', async () => {
    mockSendReview.mockRejectedValue(new Error('boom'));
    const { result, deleteNote } = setup('a.ts');
    await act(() => run(result));
    expect(deleteNote).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ description: 'boom' }));
  });

  it.each([
    ['no-session', 'Open a session first'],
    ['read-only', 'This session is read-only'],
  ])('keeps notes and toasts on %s', async (outcome, warning) => {
    mockSendReview.mockResolvedValue(outcome);
    const { result, deleteNote } = setup('a.ts');
    await act(() => run(result));
    expect(deleteNote).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(warning, expect.anything());
  });
});
