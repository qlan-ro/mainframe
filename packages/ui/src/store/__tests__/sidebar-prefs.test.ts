// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getProjects } from '@/lib/api/projects';
import { reloadProjects, resetProjectsStore } from '../projects';
import { useSidebarPrefs } from '../sidebar-prefs';

vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));

const project = (id: string) => ({ id, name: id, path: `/r/${id}`, createdAt: '', lastOpenedAt: '' });

async function list(workerId: string, ...ids: string[]) {
  setActiveDaemon({ id: workerId, kind: 'local', label: workerId, baseUrl: 'http://127.0.0.1:0', token: null });
  resetProjectsStore();
  vi.mocked(getProjects).mockResolvedValueOnce(ids.map(project));
  await reloadProjects(1);
}
const hidden = () => useSidebarPrefs.getState().hiddenProjects;

beforeEach(() => {
  localStorage.clear();
  useSidebarPrefs.setState(useSidebarPrefs.getInitialState());
});

it.each([
  ['a filter hides the projects it left out', { 'mf:filterProjectIds::local': '["a"]' }, ['b', 'c']],
  ['a filter from before several could be picked does too', { 'mf:filterProjectId::local': 'a' }, ['b', 'c']],
  ['no filter hides nothing', {}, []],
  ['an unreadable filter hides nothing', { 'mf:filterProjectIds::local': '[' }, []],
  ['a filter naming only removed projects hides nothing', { 'mf:filterProjectIds::local': '["gone"]' }, []],
])('%s', async (_, stored, expected) => {
  for (const [key, filter] of Object.entries(stored)) localStorage.setItem(key, filter);
  await list('local', 'a', 'b', 'c');
  expect(hidden()).toEqual(expected);
});

it('converts each worker once, so later choices and new projects stay', async () => {
  localStorage.setItem('mf:filterProjectIds::local', '["a"]');
  localStorage.setItem('mf:filterProjectIds::studio', '["s1"]');
  await list('local', 'a', 'b');
  useSidebarPrefs.getState().setProjectsHidden(['b'], false);
  await useSidebarPrefs.persist.rehydrate();
  await list('local', 'a', 'b', 'new');
  expect(hidden()).toEqual([]);
  await list('studio', 's1', 's2');
  expect(hidden()).toEqual(['s2']);
});

it('treats a project that two workers have as one, whichever of its ids a choice names', () => {
  const prefs = useSidebarPrefs.getState;
  prefs().setFolded('web-mac', false);
  prefs().setProjectPinned('web-studio', true);
  prefs().joinProjects([['web-mac', 'web-studio']]);
  expect(prefs().folded).toEqual({ 'web-mac': false, 'web-studio': false });
  expect([...prefs().pinnedProjects].sort()).toEqual(['web-mac', 'web-studio']);

  prefs().setProjectPinned('web-mac', false);
  prefs().setProjectsHidden(['web-studio'], true);
  expect(prefs().pinnedProjects).toEqual([]);
  expect([...hidden()].sort()).toEqual(['web-mac', 'web-studio']);
});
