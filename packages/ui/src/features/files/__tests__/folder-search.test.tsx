/** The folder picker's search over the folders each named project links, on a worker that answers one by one. */
import { get } from './picker-fixture';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '@/store/projects';
import { useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { DirectoryPickerModal } from '../DirectoryPickerModal';
import { useFolderSuggestions } from '../directory-picker/use-folder-suggestions';
import { useDirectoryPicker } from '../use-directory-picker';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'paired',
    },
  }),
}));

const named = (id: string) => ({ id, name: id, path: `/code/${id}`, kind: 'named' }) as Project;
const PROJECTS = ['one', 'two', 'three'].map(named);
/** The reads waiting for an answer, and every one asked for, as `host project`. */
let waiting: Map<string, (folders: string[] | null) => void>;
let asked: string[];
let browsed: number;

beforeEach(() => {
  [waiting, asked, browsed] = [new Map(), [], 0];
  useProjectsStore.setState({ projects: PROJECTS });
  vi.stubGlobal('fetch', async (url: string) => {
    const { hostname, pathname } = new URL(url);
    const data = (value: unknown) => Response.json({ success: true, data: value });
    const project = /\/projects\/(\w+)\/folders$/.exec(pathname)?.[1];
    if (project) {
      const read = `${hostname === 'studio.example' ? 'studio' : 'local'} ${project}`;
      asked.push(read);
      const folders = await new Promise<string[] | null>((resolve) => waiting.set(read, resolve));
      return folders ? data(folders) : new Response(null, { status: 500 });
    }
    if (pathname.endsWith('/browse')) browsed += 1;
    if (pathname.endsWith('/browse')) return data({ path: '/code', entries: [] });
    if (pathname.endsWith('/recent-folders')) return data({ folders: [] });
    return data(PROJECTS);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  useProjectsStore.setState({ projects: [] });
});

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 200))));
async function answer(read: string, folders: string[] | null) {
  await settle();
  expect([...waiting.keys()]).toContain(read);
  await act(async () => waiting.get(read)!(folders));
  await settle();
}
const search = (text: string) => act(async () => fireEvent.change(get('search'), { target: { value: text } }));
async function openPicker() {
  render(<DirectoryPickerModal />);
  await act(async () => void useDirectoryPicker.getState().pickDirectory({}));
  await settle();
}
const found = () => screen.queryAllByTestId(/^directory-picker-recent-/).map((row) => row.dataset.testid!.slice(24));

it('shows a folder as soon as its project answers, and says it is still looking until all have', async () => {
  await openPicker();
  await search('quota');
  await settle();
  expect(asked).toEqual(['local one', 'local two']);
  expect(get('recent')).toHaveTextContent('Loading folders…');
  expect(get('recent')).not.toHaveTextContent('No folder has this in its name');

  await answer('local two', ['/code/two', '/lib/quota-two']);
  expect(found()).toEqual(['/lib/quota-two']);
  await answer('local one', ['/code/one', '/lib/quota-one']);
  await answer('local three', []);
  expect(found()).toEqual(['/lib/quota-two', '/lib/quota-one']);
  expect(get('recent')).not.toHaveTextContent('Loading folders…');

  await search('nowhere');
  expect(get('recent')).toHaveTextContent('No folder has this in its name');
});

it('asks once for as long as the picker is open, however often the field is cleared', async () => {
  await openPicker();
  await search('quota');
  await settle();
  await search('');
  await search('quota');
  await answer('local one', ['/lib/quota-one']);
  await answer('local two', []);
  await answer('local three', []);
  await search('');
  await search('one');
  await settle();
  expect(found()).toEqual(['/code/one', '/lib/quota-one']);
  expect(asked).toEqual(['local one', 'local two', 'local three']);
  expect(browsed).toBe(1);
});

it('asks again, on the next search, only for what could not be read', async () => {
  await openPicker();
  await search('quota');
  await answer('local one', null);
  await answer('local two', []);
  await answer('local three', []);
  waiting.clear();
  await search('');
  await search('quota');
  await answer('local one', ['/lib/quota-one']);
  expect(found()).toEqual(['/lib/quota-one']);
  expect(asked).toEqual(['local one', 'local two', 'local three', 'local one']);
});

it('keeps each worker’s answers apart, and has them when that worker is chosen again', async () => {
  useProjectsStore.setState({ projects: [named('one')] });
  const useSearch = ({ worker }: { worker: string }) => {
    useRemoteDaemons();
    return useFolderSuggestions(worker, 'quota');
  };
  const { result, rerender } = renderHook(useSearch, { initialProps: { worker: 'local' } });
  await answer('local one', ['/lib/quota-here']);
  expect(result.current.matches).toEqual(['/lib/quota-here']);

  rerender({ worker: 'studio' });
  expect(result.current.matches).toEqual([]);
  await answer('studio one', ['/lib/quota-there']);
  await answer('studio two', []);
  await answer('studio three', []);
  expect(result.current.matches).toEqual(['/lib/quota-there']);

  rerender({ worker: 'local' });
  expect(result.current.matches).toEqual(['/lib/quota-here']);
  expect(asked.filter((read) => read.startsWith('local'))).toEqual(['local one']);
});
