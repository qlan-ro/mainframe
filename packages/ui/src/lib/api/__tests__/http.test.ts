import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { request, apiBase, ApiRequestError } from '../http';
import { createProject } from '../projects';

const { marked } = vi.hoisted(() => ({ marked: new Set<string>() }));

vi.mock('../../daemon/auth-failure-store', () => ({
  markAuthFailure: (id: string) => marked.add(id),
  clearAuthFailure: (id: string) => marked.delete(id),
  hasAuthFailure: (id: string) => marked.has(id),
  subscribeAuthFailures: () => () => {},
}));

const REMOTE = { id: 'studio', kind: 'remote' as const, label: 'S', baseUrl: 'https://studio.example.com', token: 't' };
const REMOTE_B = { id: 'gamma', kind: 'remote' as const, label: 'G', baseUrl: 'https://gamma.example.com', token: 'u' };
const LOCAL = { id: 'local', kind: 'local' as const, label: 'L', baseUrl: 'http://127.0.0.1:31500', token: null };
const OK = { success: true, data: [] };
const respond = (status: number, body: unknown = { success: false, error: 'nope' }) =>
  new Response(JSON.stringify(body), { status });
const fetchSpy = () => vi.spyOn(globalThis, 'fetch');
const projects = () => request('GET', apiBase() + '/api/projects');

beforeEach(() => {
  vi.restoreAllMocks();
  marked.clear();
});

describe('http auth', () => {
  it('sends remote requests to the remote base with its Bearer token, and local ones without', async () => {
    setActiveDaemon({ ...REMOTE, token: 'jwt123' });
    expect(apiBase(31500)).toBe('https://studio.example.com');
    const spy = fetchSpy().mockImplementation(async () => respond(200, { success: true, data: null }));
    await projects();
    expect(new Headers(spy.mock.calls[0]![1]!.headers).get('Authorization')).toBe('Bearer jwt123');
    await createProject(31415, '/srv/agent/gamma');
    expect(spy).toHaveBeenLastCalledWith('https://studio.example.com/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt123' },
      body: JSON.stringify({ path: '/srv/agent/gamma' }),
    });
    setActiveDaemon(LOCAL);
    await projects();
    expect(new Headers(spy.mock.calls[2]![1]!.headers).get('Authorization')).toBeNull();
  });
});

describe('auth-failure marking', () => {
  it.each([
    { what: 'a remote 401 marks', daemon: REMOTE, status: 401, before: false, after: true },
    { what: 'a remote 403 is policy and does not mark', daemon: REMOTE, status: 403, before: false, after: false },
    { what: 'a local 401 never marks', daemon: LOCAL, status: 401, before: false, after: false },
    { what: 'a remote 500 keeps an existing mark', daemon: REMOTE, status: 500, before: true, after: true },
    { what: 'a remote 500 adds no mark', daemon: REMOTE, status: 500, before: false, after: false },
  ])('$what', async ({ daemon, status, before, after }) => {
    setActiveDaemon(daemon);
    if (before) marked.add(daemon.id);
    fetchSpy().mockResolvedValueOnce(respond(status));
    await expect(projects()).rejects.toBeInstanceOf(ApiRequestError);
    expect(marked.has(daemon.id)).toBe(after);
  });

  it('a remote success clears the mark', async () => {
    setActiveDaemon(REMOTE);
    marked.add('studio');
    fetchSpy().mockResolvedValueOnce(respond(200, OK));
    await projects();
    expect(marked.has('studio')).toBe(false);
  });

  it.each([
    { what: 'a delayed 401 marks', status: 401, before: [], outcome: 'rejected', studio: true, gamma: false },
    {
      what: 'a delayed success clears',
      status: 200,
      before: ['studio', 'gamma'],
      outcome: 'resolved',
      studio: false,
      gamma: true,
    },
  ])(
    '$what the daemon that sent the request, not the one active now',
    async ({ status, before, outcome, studio, gamma }) => {
      setActiveDaemon(REMOTE);
      before.forEach((id) => marked.add(id));
      let land!: (res: Response) => void;
      fetchSpy().mockReturnValueOnce(new Promise<Response>((resolve) => (land = resolve)));
      const pending = projects();
      setActiveDaemon(REMOTE_B);
      land(respond(status, status === 200 ? OK : undefined));
      const settled = await pending.then(
        () => 'resolved',
        (error: unknown) => (error instanceof ApiRequestError ? 'rejected' : error),
      );
      expect(settled).toBe(outcome);
      expect(marked.has('studio')).toBe(studio);
      expect(marked.has('gamma')).toBe(gamma);
    },
  );
});
