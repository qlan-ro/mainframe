import { describe, it, expect } from 'vitest';
import { statusLabel, ruleLine, fieldLabel, winnerLabel, nowLine } from '../sync-format';
import type { ReportRow } from '@/lib/api/todos-github';

const row = (overrides: Partial<ReportRow>): ReportRow => ({
  id: 'row-1',
  todoNumber: 286,
  todoTitle: 'Sync GitHub issues',
  issueNumber: 42,
  field: 'title',
  winner: 'mainframe',
  rule: 'recency',
  localAt: '2026-07-31T13:58:02.000Z',
  remoteAt: '2026-07-31T14:04:11.000Z',
  remoteCoarse: false,
  winningValue: 'Fix the login bug',
  replacedValue: 'Fix login bug',
  ...overrides,
});

describe('sync-format labels', () => {
  it.each([
    ['statusLabel open', statusLabel('open'), 'Open'],
    ['statusLabel in_progress', statusLabel('in_progress'), 'In progress'],
    ['local close reason', statusLabel('done (wont_fix)'), 'Won’t fix'],
    ['remote close reason', statusLabel('closed as not planned'), 'Closed as not planned'],
    ['statusLabel done', statusLabel('done'), 'Done'],
    ['fieldLabel title', fieldLabel('title'), 'Title'],
    ['fieldLabel body', fieldLabel('body'), 'Body'],
    ['fieldLabel state', fieldLabel('state'), 'State'],
    ['winnerLabel github', winnerLabel('github'), 'GitHub won'],
    ['winnerLabel mainframe', winnerLabel('mainframe'), 'Mainframe won'],
    ['nowLine title', nowLine(row({ field: 'title' }), 286), 'Fix the login bug'],
    ['nowLine body', nowLine(row({ field: 'body', winningValue: 'Full body' }), 286), 'the body shown on task #286'],
    [
      'ruleLine in-progress-close has no timestamp (AC21)',
      ruleLine(row({ rule: 'in-progress-close', winner: 'github', localAt: null, remoteAt: null, field: 'state' })),
      'remote close applied to an in-progress todo',
    ],
  ])('%s', (_name, actual, expected) => {
    expect(actual).toBe(expected);
  });
});

describe('ruleLine', () => {
  it.each([
    ['tie', row({ rule: 'tie', winner: 'github', remoteAt: '2026-07-31T13:58:02.000Z' }), ['tie — remote wins']],
    ['coarse remote stamp', row({ field: 'body', remoteCoarse: true }), ['(issue timestamp, to the minute)']],
    [
      'tie with no remote stamp',
      row({ rule: 'tie', winner: 'github', remoteAt: null }),
      ['tie — remote wins', 'GitHub timestamp unavailable'],
    ],
  ])('%s', (_name, input, parts) => {
    const line = ruleLine(input);
    for (const part of parts) expect(line, part).toContain(part);
  });
});
