import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { DirectoryPickerModal } from '../../files/DirectoryPickerModal';
import { CreateProjectDialog } from '../CreateProjectDialog';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'paired',
    },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const get = (id: string) => screen.getByTestId(id);
const result = (data: unknown) => Response.json({ success: true, data });

it('browses and retries a clone on the chosen worker without switching early or cancelling with Escape', async () => {
  const close = vi.fn();
  const user = userEvent.setup();
  let fail!: () => void;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    if (pathname.endsWith('/recent-folders')) return result({ folders: [] });
    if (hostname !== 'studio.example') return result([]);
    if (pathname.endsWith('/browse'))
      return result({ path: '/home', entries: [{ name: 'repo', path: '/home/repo', type: 'directory' }] });
    if (pathname.endsWith('/clones')) {
      const job = JSON.parse(String(init.body));
      return new Promise((resolve) => {
        fail = () => resolve(result({ status: 'failed', failure: { message: job.folder + ' already exists.' } }));
      });
    }
    return result([]);
  });
  render(
    <DaemonPortProvider port={42000}>
      <TooltipProvider>
        <CreateProjectDialog close={close} />
        <DirectoryPickerModal />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await user.click(await screen.findByTestId('project-worker'));
  await user.click(await screen.findByTestId('project-worker-studio'));
  await user.click(get('project-folder-add'));
  expect(await screen.findByTestId('directory-picker-row-/home/repo')).toBeVisible();
  await user.click(get('directory-picker-cancel'));
  await user.click(get('project-clone'));
  fireEvent.change(get('project-clone-url'), { target: { value: 'dev@example.org:repo' } });
  await user.click(get('project-create'));
  await waitFor(() => expect(fail).toBeDefined());
  await user.keyboard('{Escape}');
  expect(close).not.toHaveBeenCalled();
  await act(async () => fail());
  expect(await screen.findByRole('alert')).toHaveTextContent('~/repo already exists.');
  await user.click(get('project-clone-change'));
  fireEvent.change(get('project-clone-folder'), { target: { value: '~/other' } });
  expect(get('project-clone-url')).toHaveValue('dev@example.org:repo');
  const first = fail;
  await user.click(get('project-create'));
  await waitFor(() => expect(fail).not.toBe(first));
  await act(async () => fail());
  expect(await screen.findByRole('alert')).toHaveTextContent('~/other already exists.');
  expect(getActiveDaemon().id).toBe('local');
});

vi.mock('../../daemon/use-switch-to-worker', () => ({
  useSwitchToWorker: () => async (workerId: string) => {
    const { daemonTarget } = await import('../../daemon/use-daemon-registry');
    setActiveDaemon((await daemonTarget(workerId))!);
  },
}));

it('drops folders on worker change, says which project already links a match and switches only after creation', async () => {
  const local = getActiveDaemon();
  const user = userEvent.setup();
  let created: unknown;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname !== 'studio.example' && pathname.endsWith('/recent-folders'))
      return result({ folders: [{ path: '/local/notes', lastUsedAt: '2026-01-03T00:00:00Z' }] });
    if (hostname !== 'studio.example') return result([]);
    if (pathname.endsWith('/recent-folders')) return result({ folders: [] });
    if (pathname.endsWith('/projects'))
      return result([
        { id: 'library', name: 'Library', path: '/code/library' },
        { id: 'atlas', name: 'Atlas', path: '/code/atlas', kind: 'named' },
      ]);
    if (pathname.endsWith('/projects/atlas/folders')) return result(['/code/atlas', '/code/tools']);
    if (pathname.endsWith('/browse') && searchParams.get('path') === '/code')
      return result({ path: '/code', entries: [{ name: 'tools', path: '/code/tools', type: 'directory' }] });
    if (pathname.endsWith('/named')) {
      created = JSON.parse(String(init.body));
      return result({ id: 'tools' });
    }
    if (pathname.endsWith('/bots')) return result({ bots: [{ id: 'atlas', coordinator: true }] });
    return result({ id: 'home', projectId: 'tools' });
  });
  render(
    <DaemonPortProvider port={42000}>
      <TooltipProvider>
        <CreateProjectDialog close={vi.fn()} />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  try {
    fireEvent.change(get('project-name'), { target: { value: 'notes' } });
    await user.click(await screen.findByTestId('project-match-0'));
    expect(get('project-folder-remove-0')).toBeVisible();
    await user.click(await screen.findByTestId('project-worker'));
    await user.click(await screen.findByTestId('project-worker-studio'));
    expect(screen.queryByTestId('project-folder-remove-0')).toBeNull();
    await user.clear(get('project-name'));
    await user.type(get('project-name'), 'tool');
    const match = await screen.findByRole('option', { name: /In Atlas/ });
    expect(match).toHaveTextContent('tools/codeIn Atlas');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(get('project-name')).toHaveValue('tools');
    expect(getActiveDaemon().id).toBe(local.id);
    await user.click(get('project-create'));
    await waitFor(() => expect(getActiveDaemon().id).toBe('studio'));
    expect(created).toEqual({ name: 'tools', folders: ['/code/tools'], requestId: expect.any(String) });
  } finally {
    act(() => setActiveDaemon(local));
  }
});
