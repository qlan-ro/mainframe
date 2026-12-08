import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../../lib/api', () => ({
  getCommands: vi.fn().mockResolvedValue([]),
  getSkills: vi.fn().mockResolvedValue([]),
  getAgents: vi.fn().mockResolvedValue([]),
  searchFiles: vi.fn(),
  resolveSessionTranscripts: vi.fn(),
}));

import { getAgents, resolveSessionTranscripts, searchFiles } from '../../lib/api';
import { useChatsStore } from '../../store/chats';
import { useContextPicker, type PickerItem } from '../useContextPicker';

function chat(id: string, title: string, extra: Record<string, unknown> = {}): Chat {
  return {
    id,
    title,
    projectId: 'p1',
    adapterId: 'claude',
    updatedAt: '2026-10-20T12:00:00Z',
    claudeSessionId: `sess-${id}`,
    ...extra,
  } as unknown as Chat;
}

function setup(text: string) {
  return renderHook(
    ({ text }) =>
      useContextPicker({ text, chatId: 'current', projectId: 'p1', projectPath: '/repo', adapterId: 'claude' }),
    { initialProps: { text } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAgents).mockResolvedValue([]);
  vi.mocked(searchFiles).mockResolvedValue([]);
  useChatsStore.setState({
    chats: [
      chat('current', 'This chat'),
      chat('a', 'Fix login bug'),
      chat('task', 'Fix login task', {
        parentChatId: 'current',
        delegation: { taskId: 't', role: 'review', status: 'running' },
      }),
      chat('never', 'Fix login never ran', { claudeSessionId: undefined }),
      chat('arch', 'Fix login archived', { status: 'archived' }),
    ],
  });
});

describe('quoted file mentions', () => {
  it('inserts @"path" when the path contains whitespace', async () => {
    vi.mocked(searchFiles).mockResolvedValue([{ name: 'a b.ts', path: 'my dir/a b.ts', type: 'file' }]);
    const { result } = setup('read @a');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'file')).toBe(true));

    const file = result.current.items.find((i) => i.type === 'file') as PickerItem;
    expect(result.current.selectItem(file)).toBe('read @"my dir/a b.ts" ');
  });

  it('keeps a plain path unquoted', async () => {
    vi.mocked(searchFiles).mockResolvedValue([{ name: 'app.ts', path: 'src/app.ts', type: 'file' }]);
    const { result } = setup('@ap');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'file')).toBe(true));

    expect(result.current.selectItem(result.current.items.find((i) => i.type === 'file')!)).toBe('@src/app.ts ');
  });

  it('searches with the text inside an open quote', async () => {
    setup('see @"my dir/a b');
    await waitFor(() => expect(searchFiles).toHaveBeenCalledWith('p1', 'my dir/a b', 20));
  });
});

describe('chat mentions', () => {
  it('offers only other, listed, started chats whose transcript resolved', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([{ chatId: 'a', state: 'resolved', path: '/t/a.jsonl' }]);
    const { result } = setup('@fix');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'chat')).toBe(true));

    expect(resolveSessionTranscripts).toHaveBeenCalledWith(['a']);
    const chats = result.current.items.filter((i) => i.type === 'chat');
    expect(chats).toEqual([
      { type: 'chat', name: 'Fix login bug', chatId: 'a', path: '/t/a.jsonl', description: 'Chat · Claude' },
    ]);
  });

  it('offers an orphaned task when its transcript resolves', async () => {
    const orphan = chat('orphan', 'Fix login review', {
      parentChatId: 'missing',
      delegation: { taskId: 'review', role: 'review', status: 'completed' },
    });
    useChatsStore.setState({ chats: [...useChatsStore.getState().chats, orphan] });
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([
      { chatId: 'orphan', state: 'resolved', path: '/t/review.jsonl' },
    ]);
    const { result } = setup('@fix');
    await waitFor(() => expect(result.current.items).toContainEqual(expect.objectContaining({ chatId: 'orphan' })));
  });

  it('hides a chat whose transcript is unavailable', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([
      { chatId: 'a', state: 'unavailable', reason: 'transcript-missing' },
    ]);
    const { result } = setup('@fix');
    await waitFor(() => expect(resolveSessionTranscripts).toHaveBeenCalled());

    expect(result.current.items.filter((i) => i.type === 'chat')).toEqual([]);
  });

  it('degrades silently, and stops asking, on a daemon without the resolve route', async () => {
    vi.mocked(resolveSessionTranscripts).mockRejectedValue(new Error('HTTP 404'));
    const { result, rerender } = setup('@fix');
    await waitFor(() => expect(resolveSessionTranscripts).toHaveBeenCalledTimes(1));

    rerender({ text: '@fix l' });
    expect(result.current.items.filter((i) => i.type === 'chat')).toEqual([]);
    expect(resolveSessionTranscripts).toHaveBeenCalledTimes(1);
  });

  it('inserts the label and expands to the wire form with a reference line at send', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([{ chatId: 'a', state: 'resolved', path: '/t/a.jsonl' }]);
    const { result } = setup('compare with @fix');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'chat')).toBe(true));

    const draft = result.current.selectItem(result.current.items.find((i) => i.type === 'chat')!);
    expect(draft).toBe('compare with @Fix login bug ');
    expect(result.current.expandSessionReferences(draft.trim())).toBe(
      'Referenced session @session[Fix login bug]: /t/a.jsonl\n\ncompare with @session[Fix login bug]',
    );
  });

  it('leaves text without chat mentions untouched', () => {
    const { result } = setup('hello');
    expect(result.current.expandSessionReferences('hello @src/a.ts')).toBe('hello @src/a.ts');
  });

  it('does not offer chats on a slash trigger', async () => {
    const { result } = setup('/fix');
    await act(async () => {});
    expect(resolveSessionTranscripts).not.toHaveBeenCalled();
    expect(result.current.filterMode).toBe('skills');
  });
});
