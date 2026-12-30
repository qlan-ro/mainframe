import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mfToast } from '@/lib/toast';
import { listBackgroundTasks, readBackgroundTaskOutput, stopBackgroundTask } from '../background-tasks';

vi.mock('@/lib/toast', () => ({ mfToast: { warning: vi.fn() } }));

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('readBackgroundTaskOutput', () => {
  it('asks for the full megabyte and says when the daemon left out the start', async () => {
    fetchMock.mockResolvedValueOnce(new Response('all of it'));
    expect(await readBackgroundTaskOutput('chat/1', 'bg 1')).toEqual({ text: 'all of it', truncated: false });
    const url = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(url.pathname).toBe('/api/chats/chat%2F1/background-tasks/bg%201/output');
    expect(url.searchParams.get('bytes')).toBe('1048576');
    fetchMock.mockResolvedValueOnce(new Response('the end', { headers: { 'X-Output-Truncated': 'true' } }));
    expect(await readBackgroundTaskOutput('c', 't')).toEqual({ text: 'the end', truncated: true });
  });

  it('is empty where there is no output, and fails otherwise', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 409 }));
    expect(await readBackgroundTaskOutput('c', 't')).toEqual({ text: '', truncated: false });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(readBackgroundTaskOutput('c', 't')).rejects.toThrow('Output request failed (500)');
  });
});

describe('listBackgroundTasks', () => {
  it('is given up with its signal', async () => {
    fetchMock.mockImplementation(
      (_: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('gone')))),
    );
    const controller = new AbortController();
    const tasks = listBackgroundTasks('c', controller.signal);
    controller.abort();
    await expect(tasks).rejects.toThrow('gone');
  });
});

describe('stopBackgroundTask', () => {
  it('warns when the task stopped with unchecked descendants', async () => {
    fetchMock.mockResolvedValue(Response.json({ success: true, data: { warning: 'pid 42: pgrep failed' } }));
    await stopBackgroundTask('chat', 'task');
    expect(mfToast.warning).toHaveBeenCalledExactlyOnceWith("Stopped, but some child processes couldn't be checked.");
  });

  it('keeps a recovered-task conflict actionable', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { success: false, error: 'this work started before a restart, so it can’t be stopped here' },
        { status: 409 },
      ),
    );
    await expect(stopBackgroundTask('chat', 'task')).rejects.toThrow(
      'This work started before a restart, so it can’t be stopped here.',
    );
    expect(mfToast.warning).not.toHaveBeenCalled();
  });
});
