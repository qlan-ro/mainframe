import { afterEach, expect, test, vi } from 'vitest';
import { mfToast } from '@/lib/toast';
import { stopBackgroundTask } from './background-tasks';

vi.mock('@/lib/toast', () => ({ mfToast: { warning: vi.fn() } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('shows a warning when the task stopped with unchecked descendants', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        data: { warning: 'pid 42: pgrep failed' },
      }),
    ),
  );

  await stopBackgroundTask('chat', 'task');

  expect(mfToast.warning).toHaveBeenCalledExactlyOnceWith("Stopped, but some child processes couldn't be checked.");
});

test('keeps a recovered-task conflict actionable', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ success: false, error: 'recovered background tasks cannot be stopped' }, { status: 409 }),
      ),
  );

  await expect(stopBackgroundTask('chat', 'task')).rejects.toThrow('Recovered tasks cannot be stopped.');
  expect(mfToast.warning).not.toHaveBeenCalled();
});
