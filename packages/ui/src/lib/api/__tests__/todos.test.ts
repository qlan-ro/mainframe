import { describe, it, expect } from 'vitest';
import { listTodos, startTodoSession, listAttachments, getAttachment } from '../todos';
import * as gh from '../todos-github';
import { GET, PLUGIN_DELETE, PORT, reply, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const T = '/api/plugins/todos/todos';
const H = '/api/plugins/todos/github';
const Q = 'projectId=proj-abc';
const ATT = { id: 'att-1', filename: 's.png', mimeType: 'image/png', sizeBytes: 2, createdAt: '2026-06-01' };
const LINK = {
  projectId: 'proj-abc',
  owner: 'qlan-ro',
  repo: 'mainframe',
  remoteName: 'origin',
  credentialLabel: 'github',
};
const LINK_STATUS = {
  link: LINK,
  running: true,
  latestRunId: 'run-2',
  workflowLabels: { prefixes: ['gate:'], labels: [] },
};
const PAIR = {
  todoId: 'todo-xyz',
  todoNumber: 285,
  issueNumber: 219,
  issueUrl: 'u',
  pairState: 'clean',
  stateReason: null,
};
const ISSUE = { number: 42, title: 'Fix the login bug', labels: ['bug'], pairedTodoNumber: null };
const IMPORTED = { imported: [{ issueNumber: 42, todoId: 'todo-xyz', todoNumber: 286 }], skipped: [] };
const RUN = { runId: 'run-1', finishedAt: 'x', pairsReconciled: 5, overwrites: 4, failure: null, reached: 5, total: 5 };
const REPORT = { runId: 'run-1', finishedAt: 'x', pairsReconciled: 5, failure: null, rows: [] };
const plugin = { raw: true };

describe('todos plugin routes', () => {
  itSendsRoutes([
    {
      ...plugin,
      name: 'listTodos encodes the project id',
      call: () => listTodos(PORT, 'proj/with spaces'),
      url: `${T}?projectId=proj%2Fwith%20spaces`,
      init: GET,
      data: { todos: [] },
      result: [],
    },
    {
      ...plugin,
      name: 'startTodoSession',
      call: () => startTodoSession(PORT, 'todo-xyz', 'proj-abc', 'start-1'),
      url: `${T}/todo-xyz/start-session`,
      init: send('POST', { projectId: 'proj-abc', requestId: 'start-1' }),
      data: { chatId: 'chat-new', initialMessage: 'Work on it' },
    },
    {
      ...plugin,
      name: 'listAttachments',
      call: () => listAttachments(PORT, 'todo-xyz'),
      url: `${T}/todo-xyz/attachments`,
      init: GET,
      data: { attachments: [ATT] },
      result: [ATT],
    },
    {
      ...plugin,
      name: 'getAttachment',
      call: () => getAttachment(PORT, 'todo-xyz', 'att-1'),
      url: `${T}/todo-xyz/attachments/att-1`,
      init: GET,
      data: { data: 'base64==', meta: ATT },
    },
    {
      ...plugin,
      name: 'getLink',
      call: () => gh.getLink(PORT, 'proj-abc'),
      url: `${H}/link?${Q}`,
      init: GET,
      data: LINK_STATUS,
    },
    {
      ...plugin,
      name: 'linkRepo extracts the link',
      call: () => gh.linkRepo(PORT, LINK),
      url: `${H}/link`,
      init: send('PUT', LINK),
      data: { link: LINK },
      result: LINK,
    },
    {
      name: 'unlinkRepo',
      call: () => gh.unlinkRepo(PORT, 'proj-abc'),
      url: `${H}/link?${Q}`,
      init: PLUGIN_DELETE,
      result: undefined,
    },
    {
      ...plugin,
      name: 'listPairs extracts the pairs',
      call: () => gh.listPairs(PORT, 'proj-abc'),
      url: `${H}/pairs?${Q}`,
      init: GET,
      data: { pairs: [PAIR] },
      result: [PAIR],
    },
    {
      name: 'deletePair',
      call: () => gh.deletePair(PORT, 'todo-xyz'),
      url: `${H}/pairs/todo-xyz`,
      init: PLUGIN_DELETE,
      result: undefined,
    },
    {
      ...plugin,
      name: 'listIssues extracts the issues',
      call: () => gh.listIssues(PORT, 'proj-abc'),
      url: `${H}/issues?${Q}`,
      init: GET,
      data: { issues: [ISSUE] },
      result: [ISSUE],
    },
    {
      ...plugin,
      name: 'importIssues',
      call: () => gh.importIssues(PORT, 'proj-abc', [42, 43]),
      url: `${H}/import`,
      init: send('POST', { projectId: 'proj-abc', issueNumbers: [42, 43] }),
      data: IMPORTED,
    },
    {
      ...plugin,
      name: 'publishTask extracts the pair',
      call: () => gh.publishTask(PORT, 'proj-abc', 'todo-xyz'),
      url: `${H}/publish`,
      init: send('POST', { projectId: 'proj-abc', todoId: 'todo-xyz' }),
      data: { pair: PAIR },
      result: PAIR,
    },
    {
      ...plugin,
      name: 'runSync extracts the run',
      call: () => gh.runSync(PORT, 'proj-abc'),
      url: `${H}/sync`,
      init: send('POST', { projectId: 'proj-abc' }),
      data: { run: RUN },
      result: RUN,
    },
    {
      ...plugin,
      name: 'getReport extracts the latest report',
      call: () => gh.getReport(PORT, 'proj-abc'),
      url: `${H}/report?${Q}`,
      init: GET,
      data: { report: REPORT },
      result: REPORT,
    },
    {
      ...plugin,
      name: 'getReport for a run is null before any report',
      call: () => gh.getReport(PORT, 'proj-abc', 'run-1'),
      url: `${H}/report?${Q}&runId=run-1`,
      init: GET,
      data: { report: null },
      result: null,
    },
  ]);

  it('throws when the plugin body lacks the field it extracts', async () => {
    reply({ data: [] });
    await expect(listTodos(PORT, 'proj-abc')).rejects.toThrow('Plugin response missing field "todos"');
  });
});
