/** Handing a chat off to a worker that lacks its project: the clone comes first. Only the network is fake. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultCloneFolder, repositoryFolder } from '../clone-project';
import type { HandOffRequest } from '../hand-off-request';
import { fakeCloud } from './fake-cloud';
import { conversation, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => vi.fn() }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: 'http://studio', token: 't' }),
}));

const { HandOffDialog } = await import('../MoveDialog');
const request: HandOffRequest = {
  chatId: 'c1',
  localId: 'p1',
  title: conversation.title,
  adapterId: 'claude',
  suggestion: { requestId: 'req_1', target: { kind: 'worker', name: 'Studio server' }, nextStep: null },
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  // jsdom has no layout; Radix's select asks for these when it opens.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['beside a project the worker has', ['/srv/code/site'], '/srv/code/north'],
  ['in the home folder of an empty worker', [], '~/north'],
  ['never where another project is', ['~/projects/north', '~/projects/north-2'], '~/projects/north-3'],
  ['not among an app’s own hidden folders', ['/home/ana/.mainframe/projects/x', '/home/ana/site'], '/home/ana/north'],
])('puts a clone %s', (_, paths, folder) => {
  expect(
    defaultCloneFolder(
      paths.map((path) => ({ path })),
      'north',
    ),
  ).toBe(folder);
});

it('names the folder like the project’s own or its repository, or after its name', () => {
  expect(repositoryFolder('North', '/Users/ana/code/north-app/')).toBe('north-app');
  expect(repositoryFolder('North & South', '/Users/ana/.mainframe/projects/8f2')).toBe('North-South');
  expect(repositoryFolder('North', 'git@git.test:web.git')).toBe('web');
  expect(repositoryFolder('North', ' https://git.test/shop/web.git/ ')).toBe('web');
  expect(repositoryFolder('../..')).toBe('project');
});

const cloneOf = (over: object) => ({ id: 'x', url: 'u', folder: 'f', ...over });
async function openMissing(routes: Routes) {
  const other = { id: 'site', name: 'Site', path: '/srv/code/site' };
  const worker = await signIn(fakeCloud(), {
    'GET /api/projects': [other],
    'GET /api/projects/dest-new/continuations': { objectFormat: 'sha1', tips: [] },
    ...routes,
  });
  const view = show(<HandOffDialog request={request} close={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Project on Studio server' })).toBeEnabled());
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Project on Studio server' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Clone North there' }));
  return { worker, view };
}
it('clones a missing project beside the others, into the folder the person chose, and then reviews', async () => {
  const progress = { phase: 'receiving', percent: 40 };
  const running = { status: 'running', progress };
  const { worker } = await openMissing({
    'POST /api/projects/clones': cloneOf(running),
    'GET /api/projects/clones/*': cloneOf({ status: 'done', projectId: 'dest-new' }),
  });
  const folder = screen.getByRole('textbox', { name: 'Folder on Studio server' });
  expect(folder).toHaveValue('/srv/code/north');
  fireEvent.change(folder, { target: { value: '/srv/work/north' } });
  press('Review');
  expect(await screen.findByText('Downloading the repository… 40%')).toBeVisible();
  expect(worker.calls.some((call) => call.key.endsWith('/move/review'))).toBe(false);
  expect(await screen.findByTestId('hand-off-review-body', {}, { timeout: 4000 })).toBeVisible();
  const asked = worker.calls.find((call) => call.key === 'POST /api/projects/clones')!.body;
  expect(asked).toMatchObject({ url: 'https://example.com/north.git', folder: '/srv/work/north', name: 'North' });
});

it('finds the same clone again after its answer was lost, and starts another after it failed', async () => {
  const answers: unknown[] = [
    new TypeError('Failed to fetch'),
    cloneOf({ status: 'failed', failure: { reason: 'noAccess', message: 'Sign in to Git on that worker.' } }),
    cloneOf({ status: 'done', projectId: 'dest-new' }),
  ];
  const { worker } = await openMissing({ 'POST /api/projects/clones': () => answers.shift() });
  press('Review');
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio server is offline');
  press('Review');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign in to Git on that worker.'));
  press('Review');
  await screen.findByTestId('hand-off-review-body');
  const ids = worker.calls
    .filter((call) => call.key === 'POST /api/projects/clones')
    .map((call) => (call.body as { cloneId: string }).cloneId);
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

it('stops a clone when the dialog closes', async () => {
  const running = { status: 'running', progress: { phase: 'receiving', percent: null } };
  const { worker, view } = await openMissing({
    'POST /api/projects/clones': cloneOf(running),
    'POST /api/projects/clones/*/cancel': cloneOf({ status: 'cancelled' }),
  });
  press('Review');
  await screen.findByText('Downloading the repository…');
  view.unmount();
  const { cloneId } = worker.calls.find((call) => call.key === 'POST /api/projects/clones')!.body as {
    cloneId: string;
  };
  expect(worker.calls[worker.calls.length - 1]!.key).toBe(`POST /api/projects/clones/${cloneId}/cancel`);
});
