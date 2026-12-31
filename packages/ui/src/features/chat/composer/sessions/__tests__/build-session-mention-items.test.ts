/** The `@` picker's session rows: which sessions are offered, in what order, under which label. */
import { expect, it } from 'vitest';
import type { TranscriptResolution } from '@qlan-ro/mainframe-types';
import type { SessionItem, SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { buildSessionMentionItems } from '../build-session-mention-items';

const PROJECT_NAMES = new Map([
  ['proj-1', 'Current project'],
  ['proj-2', 'Other project'],
]);

function session(remoteId: string, title?: string, custom: Partial<SessionCustom> = {}): SessionItem {
  return {
    id: remoteId,
    remoteId,
    title,
    status: 'regular',
    custom: { projectId: 'proj-1', adapterId: 'claude', vendorSessionId: 'sess', updatedAt: 1000, ...custom },
  } as SessionItem;
}

const resolved = (chatId: string): [string, TranscriptResolution] => [
  chatId,
  { chatId, state: 'resolved', path: `/t/${chatId}.jsonl` },
];

it('offers this project first, then the newest, then by id, each under a label of its own', () => {
  const sessions = [
    session('theirs', 'Theirs', { projectId: 'proj-2', adapterId: 'codex', updatedAt: 2000 }),
    session('bot', 'Other project / Coordinator', { projectId: 'proj-2', updatedAt: 1700 }),
    session('none', 'Loose', { projectId: 'x', noProject: true, updatedAt: 1500 }),
    session('untitled', undefined, { updatedAt: 100 }),
    session('tie-b', 'B', { updatedAt: 200 }),
    session('tie-a', 'A', { updatedAt: 200 }),
    session('older', 'Fix *foo* handling', { updatedAt: 300 }),
    session('newer', 'Fix `foo` handling', { updatedAt: 400 }),
  ];
  const { items, pathByChatId } = buildSessionMentionItems({
    sessions,
    projectId: 'proj-1',
    activeChatId: null,
    resolutions: new Map(sessions.map((s) => resolved(s.remoteId!))),
    projectNames: PROJECT_NAMES,
  });

  expect(items.map(({ id, label, description }) => [id, label, description])).toEqual([
    ['newer', 'Fix foo handling', undefined],
    ['older', 'Fix foo handling (2)', undefined],
    ['tie-a', 'A', undefined],
    ['tie-b', 'B', undefined],
    ['untitled', 'Untitled session', undefined],
    ['theirs', 'Theirs', 'Other project'],
    ['bot', 'Other project Coordinator', undefined],
    ['none', 'Loose', 'No project'],
  ]);
  expect(new Set(items.map((item) => item.type))).toEqual(new Set(['session']));
  expect(pathByChatId.get('older')).toBe('/t/older.jsonl');
  expect(pathByChatId.size).toBe(sessions.length);
});

it('offers neither the active chat nor one without a transcript', () => {
  const { items, pathByChatId } = buildSessionMentionItems({
    sessions: [session('active'), session('never-started'), session('not-answered'), session('other')],
    projectId: 'proj-1',
    activeChatId: 'active',
    resolutions: new Map([
      resolved('active'),
      ['never-started', { chatId: 'never-started', state: 'unavailable', reason: 'never-started' }],
      resolved('other'),
    ]),
    projectNames: PROJECT_NAMES,
  });

  expect(items.map((item) => item.id)).toEqual(['other']);
  expect([...pathByChatId.keys()]).toEqual(['other']);
});
