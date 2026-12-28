import { afterEach, beforeEach, vi } from 'vitest';

import { act, fireEvent, screen } from '@testing-library/react';
import { useRecentDirectories } from '@/store/recent-directories';

import { useDirectoryPicker } from '../use-directory-picker';

export const browse = vi.fn();
/** The daemon answers a typed path with the folder's real absolute one. */
vi.mock('@/lib/api/files', () => ({
  browseFilesystem: browse,
  openFolder: async (port: number, path: string, opts: object) => ({
    entries: await browse(port, path, opts),
    path: path.replace(/^~/, '/Users/me'),
  }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

export const PROJ = '/Users/me/proj';
export const folder = (path: string) => ({ name: path.split('/').pop()!, path, type: 'directory' });
export const get = (id: string) => screen.getByTestId(`directory-picker-${id}`);
export const query = (id: string) => screen.queryByTestId(`directory-picker-${id}`);
/** Where a path is typed: over the open folder's when picking a file, else in the search field. */
export const field = () => query('path-input') ?? get('search');
export const click = (target: Element) => act(async () => fireEvent.click(target));
export const press = (key: string) => act(async () => fireEvent.keyDown(field(), { key }));
export const typePath = (value: string) => fireEvent.change(field(), { target: { value } });
export const rows = () => screen.queryAllByTestId(/^directory-picker-row-/).map((row) => row.textContent);

beforeEach(() => {
  browse.mockReset().mockResolvedValue([]);
  useRecentDirectories.setState({ paths: [] });
});

afterEach(() => act(() => useDirectoryPicker.getState().resolve(null)));
