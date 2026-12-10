import { describe, expect, it } from 'vitest';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { deriveLaunchRows } from '../launch-view';

const config = (name: string, over: Partial<LaunchConfiguration> = {}): LaunchConfiguration => ({
  name,
  runtimeExecutable: 'pnpm',
  runtimeArgs: ['dev'],
  port: null,
  url: null,
  ...over,
});

const web = config('Web', { preview: true, port: 5173 });
const api = config('API');

describe('deriveLaunchRows', () => {
  it('keeps `starting` distinct from `running` while still marking it live', () => {
    const rows = deriveLaunchRows([web, api], { Web: 'starting', API: 'running' }, null);
    expect(rows.map((r) => r.status)).toEqual(['starting', 'running']);
    expect(rows.map((r) => r.live)).toEqual([true, true]);
  });

  it('treats `failed` as not live', () => {
    const [row] = deriveLaunchRows([api], { API: 'failed' }, null);
    expect(row).toMatchObject({ status: 'failed', live: false });
  });

  it('marks the selected config', () => {
    const rows = deriveLaunchRows([web, api], {}, 'API');
    expect(rows.map((r) => r.selected)).toEqual([false, true]);
  });

  it('marks nothing selected when the stored name is not in this project', () => {
    const rows = deriveLaunchRows([web, api], {}, 'Gone');
    expect(rows.map((r) => r.selected)).toEqual([false, false]);
  });

  it('preserves the configuration order', () => {
    const rows = deriveLaunchRows([web, api], { API: 'running' }, 'API');
    expect(rows.map((r) => r.name)).toEqual(['Web', 'API']);
  });
});
