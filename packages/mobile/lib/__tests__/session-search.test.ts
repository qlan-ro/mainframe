import { expect, it } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { listedMobileSessions } from '../session-list';
import { archivedSessions, searchSessions } from '../session-search';

const now = new Date(2026, 11, 7, 12).getTime();
const projects = [
  { id: 'field', name: 'field-guide' },
  { id: 'ledger', name: 'ledger-api' },
] as Project[];
const pull = (number: number, source: 'created' | 'mentioned') => [{ url: '', owner: '', repo: '', number, source }];

let age = 0;
const chat = (title: string, extra: Partial<Chat> = {}) =>
  ({
    id: title,
    title,
    projectId: 'ledger',
    adapterId: 'claude',
    status: 'active',
    temporary: false,
    noProject: false,
    createdAt: '',
    updatedAt: new Date(now - ++age * 60_000).toISOString(),
    ...extra,
  }) as Chat;

const CHATS = [
  chat('Check the export'),
  chat('Move the export to a queue', { detectedPrs: pull(212, 'mentioned') }),
  chat('Round cents', { detectedPrs: pull(212, 'created'), branchName: 'fix/refund-rounding' }),
  chat('Show refunds'),
  chat('Refund rules', { status: 'archived' }),
  chat('Review refunds', { status: 'archived', automationRunId: 'run' }),
];

function search(query: string, scope: string[] = []) {
  const filters = {
    filterProjectIds: new Set(scope),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const said = new Map([
    ['Check the export', { id: 'Check the export', role: 'user' as const, snippet: 'the refund of order 1182' }],
  ]);
  const groups = searchSessions(listedMobileSessions(CHATS), archivedSessions(CHATS), {
    query,
    projects,
    filters,
    said: query === 'refund' ? said : new Map(),
    state: { now },
  });
  return groups.map(({ label, rows }) => [
    label,
    rows.map(({ title, where }) => [title, where].filter(Boolean).join(' | ')),
  ]);
}

it('looks past the chosen project and into archived sessions, and says where a word was found', () => {
  expect(search('refund', ['field'])).toEqual([
    ['field-guide', []],
    [
      'Other projects',
      ['Show refunds', 'Round cents | Branch fix/refund-rounding', 'Check the export | You: the refund of order 1182'],
    ],
    ['Archived', ['Refund rules']],
  ]);
  expect(search('nothing', ['field'])).toEqual([]);
});

it.each(['212', '#212'])('finds the session that opened pull request %s before the one that mentions it', (query) => {
  expect(search(query)).toEqual([
    [undefined, ['Round cents | Opened pull request #212', 'Move the export to a queue | Mentions pull request #212']],
  ]);
});
