import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { hasAuthFailure, clearAuthFailure } from '@/lib/daemon/auth-failure-store';
import { useDaemonRegistry } from '../daemon/use-daemon-registry';
import { OtherEnvironments } from './OtherEnvironments';

const context = vi.hoisted(() => ({ id: 'local', kind: 'local', port: 9010 }));

vi.mock('../daemon/active-daemon-context', () => ({
  useActiveDaemon: () => ({ target: context, switchTo: vi.fn() }),
}));
vi.mock('./runtime/daemon-port-context', () => ({ useDaemonPort: () => context.port }));

const host = new FakeHostBridge();
const fetchMock = vi.fn<typeof fetch>();
const project = { id: 'p1', name: 'Workspace' };
const session = { id: 's1', projectId: 'p1', title: 'Review notes' };

const ok = (data: unknown) => Response.json({ success: true, data });

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function pair(id: string, token?: string) {
  await host.daemons.upsert({ id, label: id, kind: 'remote', host: `${id}.example.test` });
  if (token) await host.daemons.setToken(id, token);
}

beforeEach(() => {
  Object.assign(context, { id: 'local', kind: 'local', port: 9010 });
  setHostForTesting(host);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(async () => {
  for (const { id } of await host.daemons.list()) {
    await host.daemons.remove(id);
    clearAuthFailure(id);
  }
  resetHostForTesting();
  vi.unstubAllGlobals();
});

it('hides the disclosure with a single environment', async () => {
  await act(async () => {
    render(<OtherEnvironments />);
  });
  expect(screen.queryByRole('button', { name: 'Other environments' })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('opens by keyboard and browses matching IDs with distinct origins and credentials', async () => {
  await pair('studio', 'example-studio');
  await pair('laptop', 'example-laptop');
  fetchMock.mockImplementation(async (url) =>
    ok(
      String(url).endsWith('/projects')
        ? [project]
        : [
            session,
            { ...session, id: 'temp', title: 'Temporary', temporary: true },
            { ...session, id: 'side', title: 'Side chat', parentChatId: 's1', temporary: true },
            { ...session, id: 'orphan', title: 'Missing project session', projectId: 'missing' },
          ],
    ),
  );
  const user = userEvent.setup();
  render(<OtherEnvironments />);
  const button = await screen.findByRole('button', { name: 'Other environments' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(fetchMock).not.toHaveBeenCalled();
  button.focus();
  await user.keyboard('{Enter}');
  const studio = await screen.findByRole('region', { name: 'studio' });
  const laptop = screen.getByRole('region', { name: 'laptop' });
  await user.click(await within(studio).findByText('Review notes'));
  expect(await within(laptop).findByText('Review notes')).toBeTruthy();
  expect(within(studio).getByText('No matching project')).toBeTruthy();
  expect(screen.queryByText('Temporary')).toBeNull();
  expect(screen.queryByText('Side chat')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  for (const id of ['studio', 'laptop']) {
    for (const route of ['projects', 'chats']) {
      expect(fetchMock).toHaveBeenCalledWith(
        `https://${id}.example.test/api/${route}`,
        expect.objectContaining({
          method: 'GET',
          headers: { Authorization: `Bearer example-${id}` },
        }),
      );
    }
  }
});

it('shows missing credentials and a rejected target alongside an empty successful target', async () => {
  await pair('studio', 'example-studio');
  await pair('laptop', 'example-laptop');
  await pair('offline');
  fetchMock.mockImplementation(async (url) =>
    String(url).includes('studio') ? Response.json({ error: 'Unauthorized' }, { status: 401 }) : ok([]),
  );
  render(<OtherEnvironments />);
  await userEvent.click(await screen.findByRole('button', { name: 'Other environments' }));
  expect(await within(screen.getByRole('region', { name: 'laptop' })).findByText('No sessions')).toBeTruthy();
  for (const name of ['studio', 'offline']) {
    expect(await within(screen.getByRole('region', { name })).findByText('Needs repair')).toBeTruthy();
  }
  expect(hasAuthFailure('studio')).toBe(true);
  expect(hasAuthFailure('laptop')).toBe(false);
  expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('offline'))).toBe(true);
});

it('discards an old response after refresh and aborts in-flight reads on removal', async () => {
  await pair('studio', 'example-studio');
  const pending = deferredResponse();
  fetchMock.mockReturnValueOnce(pending.promise);
  fetchMock.mockImplementation(async (url) => ok(String(url).endsWith('/projects') ? [project] : [session]));
  render(<OtherEnvironments />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Other environments' }));
  expect(screen.getByText('Loading…')).toBeTruthy();
  const oldSignal = fetchMock.mock.calls[0]?.[1]?.signal;
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Review notes')).toBeTruthy();
  expect(oldSignal?.aborted).toBe(true);
  await act(async () => {
    pending.resolve(ok([]));
  });
  expect(screen.getByText('Review notes')).toBeTruthy();

  const registry = renderHook(useDaemonRegistry);
  const removalResponse = deferredResponse();
  fetchMock.mockReturnValueOnce(removalResponse.promise);
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  const removalSignal = fetchMock.mock.lastCall?.[1]?.signal;
  await act(async () => {
    await registry.result.current.remove('studio');
  });
  expect(removalSignal?.aborted).toBe(true);
  await act(async () => {
    removalResponse.resolve(Response.json({}, { status: 401 }));
  });
  expect(screen.queryByRole('button', { name: 'Other environments' })).toBeNull();
  expect(hasAuthFailure('studio')).toBe(false);
});

it('keeps the previous snapshot on failure and uses the actual local origin while remote is active', async () => {
  await pair('studio', 'example-studio');
  const view = render(<OtherEnvironments />);
  await screen.findByRole('button', { name: 'Other environments' });
  Object.assign(context, { id: 'studio', kind: 'remote', port: 443 });
  view.rerender(<OtherEnvironments />);
  fetchMock.mockImplementation(async (url) =>
    ok(String(url).endsWith('/projects') ? [project] : [{ ...session, parentChatId: 'original' }]),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Other environments' }));
  const local = screen.getByRole('region', { name: 'This Mac' });
  expect(await within(local).findByText('Review notes')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    'http://127.0.0.1:9010/api/chats',
    expect.not.objectContaining({ headers: expect.anything() }),
  );
  fetchMock.mockRejectedValue(new Error('Offline'));
  await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await within(local).findByText('Unavailable · showing previous snapshot')).toBeTruthy();
  expect(within(local).getByText('Review notes')).toBeTruthy();
});
