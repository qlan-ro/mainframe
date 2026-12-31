/** The batched daemon read behind the `@` picker's session rows. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { openAfterFirstPaintForTests, resetAfterFirstPaint } from '@/lib/after-first-paint';
import type { Project, TranscriptResolution } from '@qlan-ro/mainframe-types';

const { view, resolveTranscripts } = vi.hoisted(() => ({
  view: { threadItems: [] as unknown[] },
  resolveTranscripts: vi.fn<(port: number, chatIds: string[]) => Promise<TranscriptResolution[]>>(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (s: unknown) => unknown) => selector({ threads: view }),
}));
vi.mock('@/lib/api/session-transcripts', () => ({ resolveSessionTranscripts: resolveTranscripts }));

import { useDirectory } from '@/features/projects/bot-listings';
import { useProjectsStore } from '@/store/projects';
import { useSessionMentionSource } from '../use-session-mention-source';

const thread = (remoteId: string, custom: Record<string, unknown> = {}) => ({
  id: remoteId,
  remoteId,
  title: remoteId,
  status: 'regular',
  custom: { projectId: 'proj-1', adapterId: 'claude', vendorSessionId: 'sess', updatedAt: 100, ...custom },
});
const resolved = (chatId: string, path = `/t/${chatId}.jsonl`): TranscriptResolution => ({
  chatId,
  state: 'resolved',
  path,
});
const renderSource = (projectId: string | null = 'proj-1') =>
  renderHook(() => useSessionMentionSource({ port: 31415, projectId, activeChatId: null }));

beforeEach(() => {
  vi.resetAllMocks();
  view.threadItems = [thread('c1')];
});

it.each(['proj-1', null])(
  'asks once, about started sessions only, and offers those found (project %s)',
  async (project) => {
    view.threadItems = [
      thread('c1'),
      thread('c2', { vendorSessionId: undefined }),
      thread('c3', { projectId: 'proj-2', adapterId: 'codex' }),
    ];
    resolveTranscripts.mockResolvedValue([resolved('c1'), resolved('c3')]);
    const { result } = renderSource(project);

    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['c1', 'c3']));
    expect(resolveTranscripts).toHaveBeenCalledExactlyOnceWith(31415, ['c1', 'c3']);
    expect(result.current.pathByChatId.get('c3')).toBe('/t/c3.jsonl');
  },
);

it('refresh() asks again, and a slower, earlier answer does not replace the newer one', async () => {
  let answerFirst!: (value: TranscriptResolution[]) => void;
  resolveTranscripts
    .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    .mockResolvedValueOnce([resolved('c1', '/t/new.jsonl')]);
  const { result } = renderSource();
  await waitFor(() => expect(resolveTranscripts).toHaveBeenCalledTimes(1));

  await act(async () => result.current.refresh());
  expect(result.current.pathByChatId.get('c1')).toBe('/t/new.jsonl');
  await act(async () => answerFirst([resolved('c1', '/t/stale.jsonl')]));
  expect(result.current.pathByChatId.get('c1')).toBe('/t/new.jsonl');
});

it('a failed refresh keeps the rows and is logged', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  resolveTranscripts.mockResolvedValueOnce([resolved('c1')]).mockRejectedValueOnce(new Error('network down'));
  const { result } = renderSource();
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  const before = result.current.items;

  await act(async () => result.current.refresh());
  expect(warn).toHaveBeenCalledExactlyOnceWith('[session-mentions] transcript resolution failed', expect.any(Error));
  expect(result.current.items).toEqual(before);
});

it('opens the session picker immediately during startup without asking twice at first paint', async () => {
  resetAfterFirstPaint();
  try {
    resolveTranscripts.mockResolvedValue([resolved('c1')]);
    const { result } = renderSource();
    expect(resolveTranscripts).not.toHaveBeenCalled();
    await act(async () => result.current.refresh());
    expect(result.current.pathByChatId.get('c1')).toBe('/t/c1.jsonl');
    await act(async () => openAfterFirstPaintForTests());
    expect(resolveTranscripts).toHaveBeenCalledTimes(1);
  } finally {
    openAfterFirstPaintForTests();
  }
});

it('writes a coordinator with its project, as the phone does', async () => {
  useProjectsStore.setState({ projects: [{ id: 'proj-1', name: 'northwind' } as Project] });
  const bots = [{ id: 'b', name: 'Coordinator', coordinator: true, chatId: 'c1' }];
  useDirectory.setState({ entries: new Map([['proj-1', { loading: false, data: { bots } as never }]]) });
  resolveTranscripts.mockResolvedValue([resolved('c1')]);
  const { result } = renderSource();
  await waitFor(() => expect(result.current.items[0]?.label).toBe('northwind Coordinator'));
  useDirectory.setState({ entries: new Map() });
});
