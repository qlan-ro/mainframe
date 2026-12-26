import { expect, it } from 'vitest';
import { WorkspaceHtmlRequestSchema } from '../index.js';

it.each([
  { path: 'report.html' },
  { path: '/report.html', chatId: 'chat' },
  { path: '/report.html', projectId: '../project' },
  { path: '/report.html', folder: '/api' },
  { path: '/report.html', folder: '/api', projectId: 'p', chatId: 'chat' },
  { path: '/report.html', folder: 'api', projectId: 'p' },
  { path: '/report.html', ticket: 'extra' },
  { path: '/report.html', purpose: 'publish' },
  { path: '/re\0port.html' },
  { path: '/' + 'é'.repeat(2048) + '.html' },
])('rejects invalid workspace HTML requests %j', (target) => {
  expect(WorkspaceHtmlRequestSchema.safeParse({ purpose: 'source', ...target }).success).toBe(false);
});
