import { describe, expect, it, vi } from 'vitest';
import type { MainframeCapabilities } from '@qlan-ro/mainframe-types';
import { RpcError } from '../src/acp-rpc-error';
import {
  closeSession,
  listAllSessions,
  newSession,
  resumeRequest,
  resumeSession,
  type ResumeArgs,
} from '../src/acp-session-requests';

/** Answers each request from `answer`; a thrown `RpcError` is the daemon's refusal. */
function daemon(answer: (method: string, params: Record<string, unknown>) => unknown) {
  const requests: Array<[string, unknown]> = [];
  const connection = {
    async sendRequest(method: string, params?: unknown, onSuccess?: (result: unknown) => void) {
      requests.push([method, params]);
      const result = answer(method, params as Record<string, unknown>);
      onSuccess?.(result);
      return result;
    },
  };
  return { connection, requests };
}

const session = (id: string) => ({ sessionId: id, cwd: '/garden', title: null, _meta: { '_mainframe.dev': {} } });

describe('session/new', () => {
  it('sends the request as given and returns the new session with its home', async () => {
    const reply = { sessionId: 'seedlings', _meta: { '_mainframe.dev': { projectId: 'garden' } } };
    const { connection, requests } = daemon(() => reply);
    const request = { cwd: '/garden', mcpServers: [], _meta: { '_mainframe.dev': { projectId: 'garden' } } };

    await expect(newSession(connection, request)).resolves.toEqual(reply);
    expect(requests).toEqual([['session/new', request]]);
  });

  it('passes the daemon’s refusal through with its code', async () => {
    const { connection } = daemon(() => {
      throw new RpcError(-32602, 'cwd is not the project’s root or worktree');
    });
    await expect(newSession(connection, { cwd: '/elsewhere' })).rejects.toMatchObject({ code: -32602 });
  });
});

describe('session/list', () => {
  it('follows nextCursor through every page, keeping the filter', async () => {
    const pages: Record<string, unknown> = {
      first: { sessions: [session('a'), session('b')], nextCursor: 'v1.02' },
      'v1.02': { sessions: [session('c')], nextCursor: 'v1.03' },
      'v1.03': { sessions: [], nextCursor: null },
    };
    const { connection, requests } = daemon((_method, params) => pages[(params.cursor as string) ?? 'first']);

    const sessions = await listAllSessions(connection, { cwd: '/garden' });
    expect(sessions.map(({ sessionId }) => sessionId)).toEqual(['a', 'b', 'c']);
    expect(requests).toEqual([
      ['session/list', { cwd: '/garden' }],
      ['session/list', { cwd: '/garden', cursor: 'v1.02' }],
      ['session/list', { cwd: '/garden', cursor: 'v1.03' }],
    ]);
  });

  it('rejects with the daemon’s code for a cursor it did not issue', async () => {
    const { connection } = daemon((_method, params) => {
      if (params.cursor) throw new RpcError(-32602, 'invalid cursor');
      return { sessions: [session('a')], nextCursor: 'forged' };
    });
    await expect(listAllSessions(connection)).rejects.toMatchObject({ code: -32602 });
  });
});

describe('session/close', () => {
  it('names the session and resolves on the empty reply', async () => {
    const { connection, requests } = daemon(() => ({}));
    await closeSession(connection, 'seedlings');
    expect(requests).toEqual([['session/close', { sessionId: 'seedlings' }]]);
  });

  it('passes an unknown session’s -32002 through', async () => {
    const { connection } = daemon(() => {
      throw new RpcError(-32002, 'session not found', { sessionId: 'gone' });
    });
    await expect(closeSession(connection, 'gone')).rejects.toMatchObject({ code: -32002, data: { sessionId: 'gone' } });
  });
});

describe('session/resume', () => {
  const WINDOWED: MainframeCapabilities = { windowedHistory: true, revisionCursors: true, itemCreationMarkers: true };
  const base = { sessionId: 'seedlings', cwd: '/garden' };

  it.each<[string, Omit<ResumeArgs, 'sessionId' | 'cwd'>, MainframeCapabilities | null, object]>([
    ['state only', {}, WINDOWED, base],
    ['state only, even with a window to hand', { window: { containers: 5 } }, WINDOWED, base],
    [
      'a replay on a windowed daemon, with the default window',
      { replayFrom: { type: 'start' } },
      WINDOWED,
      { ...base, replayFrom: { type: 'start' }, _meta: { '_mainframe.dev': { window: { containers: 40 } } } },
    ],
    [
      'a replay on a daemon without revision cursors, unwindowed',
      { replayFrom: { type: 'start' } },
      { windowedHistory: true, itemCreationMarkers: true },
      { ...base, replayFrom: { type: 'start' } },
    ],
    [
      'a history retry',
      { replayFrom: { type: 'start' }, historyRetry: 'segment-2' },
      null,
      { ...base, replayFrom: { type: 'start' }, _meta: { '_mainframe.dev': { historyRetry: 'segment-2' } } },
    ],
  ])('asks for %s', (_name, args, capabilities, expected) => {
    expect(resumeRequest({ ...base, ...args }, capabilities)).toStrictEqual(expected);
  });

  it('hands the reply over inside its own frame handler, before the promise settles', async () => {
    const order: string[] = [];
    const { connection } = daemon(() => ({ _meta: { '_mainframe.dev': { itemCount: 2 } } }));
    const onReply = vi.fn(() => void order.push('reply'));

    const resumed = resumeSession(connection, { ...base, replayFrom: { type: 'start' }, onReply }, null);
    order.push('sent');
    await resumed;
    order.push('settled');

    expect(order).toEqual(['reply', 'sent', 'settled']);
    expect(onReply).toHaveBeenCalledWith({ _meta: { '_mainframe.dev': { itemCount: 2 } } });
  });
});
