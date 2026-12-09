import { describe, expect, it } from 'vitest';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import type { GeneralSettingsPatch } from '../settings';
import { getGeneralSettings, updateGeneralSettings } from '../settings';
import { PORT, reply, withLocalDaemon } from './route-harness';

withLocalDaemon();

const general = (data: unknown) => reply({ success: true, data });

describe('general settings validation', () => {
  it('defaults idle compaction to off for an older daemon and keeps a valid value', async () => {
    const older: Partial<typeof GENERAL_DEFAULTS> = { ...GENERAL_DEFAULTS };
    delete older.idleCompaction;
    general(older);
    expect((await getGeneralSettings(PORT)).idleCompaction).toEqual({ enabled: false });
    general({ ...older, idleCompaction: { enabled: true } });
    expect((await getGeneralSettings(PORT)).idleCompaction).toEqual({ enabled: true });
  });

  it.each(['true', 1, null, [], {}])('rejects malformed enabled=%j on GET and before PUT', async (enabled) => {
    general({ ...GENERAL_DEFAULTS, idleCompaction: { enabled } });
    await expect(getGeneralSettings(PORT)).rejects.toThrow();
    const sent = reply({ success: true });
    const patch = { worktreeDir: 'other', idleCompaction: { enabled } } as unknown as GeneralSettingsPatch;
    await expect(updateGeneralSettings(PORT, patch)).rejects.toThrow();
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([
    ['a nested notification field', { notifications: { chat: { taskComplete: 'true' } } }],
    ['an existing general field', { updateChannel: 'invalid' }],
  ])('parses %s instead of casting the response', async (_what, drift) => {
    general({ ...GENERAL_DEFAULTS, ...drift });
    await expect(getGeneralSettings(PORT)).rejects.toThrow();
  });
});
