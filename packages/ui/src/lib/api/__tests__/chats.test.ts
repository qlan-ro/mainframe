import { describe, it, expect, vi } from 'vitest';
import type { Chat, SessionContext } from '@qlan-ro/mainframe-types';
import * as chats from '../chats';
import { createTag, getChatTags, setChatTags } from '../tags';
import { getAttachment } from '../attachments';
import { getSessionContext } from '../context';
import { getExternalSessions, importExternalSession } from '../external-sessions';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { GET, LOCAL_DAEMON, PORT, POST, reply, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const CHAT = { id: 'c1', adapterId: 'claude', projectId: 'p1', title: 'T' } as Chat;
const CONTEXT: SessionContext = {
  globalFiles: [],
  projectFiles: [],
  mentions: [],
  attachments: [],
  modifiedFiles: [],
  skillFiles: [],
};
const CREATE = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'claude-opus-4-5',
  worktreePath: '/tmp/wt',
  branchName: 'feat/x',
  permissionMode: 'default',
} as const;
const IMPORT = {
  sessionId: 's1',
  adapterId: 'claude',
  title: 'Fix the parser',
  createdAt: '2026-01-01T00:00:00.000Z',
  modifiedAt: '2026-06-01T10:00:00.000Z',
};
const PAGE = { sessions: [], total: 0, nextOffset: null };
const C = '/api/chats/c1';

describe('chat routes', () => {
  itSendsRoutes([
    {
      name: 'listChats without a filter',
      call: () => chats.listChats(PORT),
      url: '/api/chats',
      init: GET,
      data: [CHAT],
    },
    {
      name: 'createChat forwards every body field',
      call: () => chats.createChat(PORT, CREATE),
      url: '/api/chats',
      init: send('POST', CREATE),
      data: CHAT,
    },
    {
      name: 'renameChat',
      call: () => chats.renameChat(PORT, 'c1', 'New'),
      url: `${C}/title`,
      init: send('PATCH', { title: 'New' }),
      data: CHAT,
    },
    {
      name: 'pinChat',
      call: () => chats.pinChat(PORT, 'c1', true),
      url: `${C}/pinned`,
      init: send('PATCH', { pinned: true }),
      data: CHAT,
    },
    {
      name: 'archiveChat deleting the worktree reports what was kept',
      call: () => chats.archiveChat(PORT, 'c1', true),
      url: `${C}/archive?deleteWorktree=true`,
      init: POST,
      data: { worktree: 'in_use' },
    },
    {
      name: 'archiveChat keeping the worktree still sends the flag',
      call: () => chats.archiveChat(PORT, 'c1', false),
      url: `${C}/archive?deleteWorktree=false`,
      init: POST,
      result: { worktree: null },
    },
    {
      name: 'unarchiveChat',
      call: () => chats.unarchiveChat(PORT, 'c1'),
      url: `${C}/unarchive`,
      init: POST,
      data: CHAT,
    },
    {
      name: 'forkChat sends no body',
      call: () => chats.forkChat(PORT, 'c1'),
      url: `${C}/fork`,
      init: POST,
      data: CHAT,
    },
    {
      name: 'resumeChat waits for the full lifecycle by default',
      call: () => chats.resumeChat(PORT, 'c1'),
      url: `${C}/resume`,
      init: POST,
    },
    {
      name: 'resumeChat waiting for the transcript',
      call: () => chats.resumeChat(PORT, 'c1', { waitFor: 'transcript' }),
      url: `${C}/resume?waitFor=transcript`,
      init: POST,
    },
    {
      name: 'resumeChat with a persisted initial window',
      call: () => chats.resumeChat(PORT, 'c1', { waitFor: 'transcript', initialWindow: true }),
      url: `${C}/resume?waitFor=transcript&initialWindow=true`,
      init: POST,
    },
    { name: 'trustWorkspace', call: () => chats.trustWorkspace(PORT, 'c1'), url: `${C}/trust-workspace`, init: POST },
    { name: 'discardChat', call: () => chats.discardChat(PORT, 'c1'), url: `${C}/discard`, init: POST },
    {
      name: "getToolResultContent reads the chat's own transcript",
      call: () => chats.getToolResultContent(PORT, 'c1', 'tool_1'),
      url: `${C}/tool-result/tool_1`,
      init: GET,
      data: { content: 'full' },
      result: 'full',
    },
    {
      name: "getToolResultContent reads a sub-agent's transcript",
      call: () => chats.getToolResultContent(PORT, 'c1', 'tool_1', 'worker'),
      url: `${C}/tool-result/tool_1?agent=worker`,
      init: GET,
      data: { content: 'full' },
      result: 'full',
    },
    {
      name: 'createTag with a color',
      call: () => createTag(PORT, 'backend', 'red'),
      url: '/api/tags',
      init: send('POST', { name: 'backend', color: 'red' }),
      data: { name: 'backend' },
    },
    { name: 'getChatTags', call: () => getChatTags(PORT, 'c1'), url: `${C}/tags`, init: GET, data: ['backend'] },
    {
      name: 'setChatTags clears with an empty list',
      call: () => setChatTags(PORT, 'c1', []),
      url: `${C}/tags`,
      init: send('PUT', { tags: [] }),
      data: [],
    },
    {
      name: 'getAttachment',
      call: () => getAttachment(PORT, 'c1', 'att-1'),
      url: `${C}/attachments/att-1`,
      init: GET,
      data: { name: 'p.png', data: 'AAAA' },
    },
    {
      name: 'getSessionContext',
      call: () => getSessionContext(PORT, 'c1'),
      url: `${C}/context`,
      init: GET,
      data: CONTEXT,
    },
    {
      name: 'getExternalSessions pages with offset and limit',
      call: () => getExternalSessions(PORT, 'p1', { offset: 50, limit: 50 }),
      url: '/api/projects/p1/external-sessions?offset=50&limit=50',
      init: GET,
      data: PAGE,
    },
    {
      name: 'getExternalSessions defaults to the first 50',
      call: () => getExternalSessions(PORT, 'p1'),
      url: '/api/projects/p1/external-sessions?offset=0&limit=50',
      init: GET,
      data: PAGE,
    },
    {
      name: 'importExternalSession sends the required and optional fields',
      call: () => importExternalSession(PORT, 'p1', IMPORT),
      url: '/api/projects/p1/external-sessions/import',
      init: send('POST', IMPORT),
      data: CHAT,
    },
  ]);

  it('keeps listChats URLs canonical and encodes each filter as one parameter', async () => {
    setActiveDaemon({ ...LOCAL_DAEMON, baseUrl: 'https://DAEMON.example:443' });
    reply({ success: true, data: [] });
    await chats.listChats(PORT, { project: '', tags: ['a b', 'c'], synthetic: ['x', 'y'], includeTemporary: true });
    expect(fetch).toHaveBeenCalledWith(
      'https://daemon.example/api/chats?project=&tags=a+b%2Cc&synthetic=x%2Cy&includeTemporary=true',
      GET,
    );
  });
});

describe('chatExists', () => {
  it('is true for a chat the daemon answers with and false for its 404', async () => {
    reply({ success: true, data: CHAT });
    expect(await chats.chatExists('c1')).toBe(true);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`http://127.0.0.1:${PORT}${C}`, GET);
    reply({ success: false, error: 'Chat not found' }, 404);
    expect(await chats.chatExists('c1')).toBe(false);
  });

  it('answers nothing for an unreachable or failing daemon', async () => {
    const offline = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(offline));
    await expect(chats.chatExists('c1')).rejects.toBe(offline);
    reply({ success: false, error: 'boom' }, 500);
    await expect(chats.chatExists('c1')).rejects.toMatchObject({ message: 'boom', status: 500 });
  });
});

describe('cancelQueuedMessage', () => {
  it('DELETEs the queued message', async () => {
    reply({ success: true, data: { cancelled: true } });
    expect(await chats.cancelQueuedMessage(PORT, 'c1', 'm1')).toBe('cancelled');
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`http://127.0.0.1:${PORT}${C}/queue/m1`, { method: 'DELETE' });
  });

  it.each([
    ['a refusal with reason sent', { cancelled: false, reason: 'sent' }, 'sent'],
    ['a refusal with reason unknown', { cancelled: false, reason: 'unknown' }, 'unknown'],
    ['a refusal with reason not_found', { cancelled: false, reason: 'not_found' }, 'not_found'],
    ['a refusal without a reason, never as sent', { cancelled: false }, 'unknown'],
    ['an older daemon with no data as taken back', undefined, 'cancelled'],
    ['an older daemon with an empty object as taken back', {}, 'cancelled'],
  ])('reads %s', async (_what, data, outcome) => {
    reply({ success: true, data });
    expect(await chats.cancelQueuedMessage(PORT, 'c1', 'm1')).toBe(outcome);
  });
});
