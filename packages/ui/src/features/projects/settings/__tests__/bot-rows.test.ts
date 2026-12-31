import { describe, expect, it } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { botRows, placeKey, type BotSources, type WorkerRead } from '../bot-rows';
import { coordinator, claude, finch, iris, listing, makeBot } from './fixtures';

const origin = { workerId: 'local', projectId: 'p' };
const there = { workerId: 'studio', projectId: 'sp' };
const remote = { ...there, botId: 'finch', name: 'Finch', face: 'sunny' } as const;
const shared = {
  id: 's',
  name: 'Designer',
  workerId: 'w',
  workerName: 'Build server',
  adapterId: 'codex',
  model: null,
};
const names: Record<string, string> = { local: 'This Mac', studio: 'Studio' };

const rows = (over: Partial<BotSources>) =>
  botRows({
    origin,
    directory: listing(coordinator),
    coordinatorWorker: 'local',
    coordinatorPinned: false,
    remote: [],
    reads: {},
    shared: [],
    cloudWorkers: [],
    adapters: [claude] as unknown as AdapterInfo[],
    chatModel: () => undefined,
    workerName: (id) => names[id] ?? id,
    ...over,
  });
const remoteRow = (read?: WorkerRead) =>
  rows({ remote: [remote], reads: read ? { [placeKey(there)]: read } : {} }).find((r) => r.id === 'finch')!;

it('puts the coordinator first and every other bot by name, without removed bots or duplicates of shared ones', () => {
  const gone = makeBot({ id: 'gone', name: 'Bruno', removedAt: '2026-12-01' });
  const attached = makeBot({ id: 'attached', name: 'Designer', shared: true });
  const list = rows({
    directory: listing(
      iris,
      makeBot({ id: 'c10', name: 'copy 10' }),
      makeBot({ id: 'c2', name: 'Copy 2' }),
      gone,
      attached,
      coordinator,
    ),
    remote: [remote],
    shared: [shared as SharedBot],
  });
  expect(list.map((r) => r.name)).toEqual(['Coordinator', 'Copy 2', 'copy 10', 'Designer', 'Finch', 'Iris']);
});

it('names the model a bot’s conversation uses, then its own, then only the provider', () => {
  const list = rows({
    directory: listing(
      coordinator,
      iris,
      makeBot({ id: 'new', name: 'New', adapterId: null }),
      makeBot({ id: 'plain', name: 'Plain' }),
    ),
    chatModel: (chatId) => (chatId === 'home' ? { adapterId: 'codex', model: 'gpt-5.4' } : undefined),
  });
  expect(list.map((r) => [r.name, r.runsWith])).toEqual([
    ['Coordinator', 'codex · gpt-5.4'],
    ['Iris', 'Claude · Opus 4.8'],
    ['New', 'Default provider'],
    ['Plain', 'Claude'],
  ]);
});

const offline = 'Studio is offline or unreachable.';
it.each<[string, WorkerRead | undefined, object]>([
  ['not read yet', undefined, { state: 'loading', blocked: 'Checking Studio…', about: '', face: 'sunny' }],
  ['read', { data: listing(finch) }, { state: 'ready', blocked: undefined, about: 'Review designs.', face: 'dash' }],
  ['offline, never read', { failed: offline }, { state: 'offline', blocked: offline, about: '' }],
  [
    'offline, read before',
    { data: listing(finch), failed: offline },
    { state: 'offline', about: 'Review designs.', face: 'dash' },
  ],
  ['read without the bot', { data: listing(coordinator) }, { state: 'missing' }],
  ['read before the bot joined', { data: listing(coordinator), stale: true }, { state: 'loading' }],
])('describes a bot on another worker: %s', (_, read, expected) => {
  expect(remoteRow(read)).toMatchObject({ name: 'Finch', worker: 'Studio', audience: 'Only you', ...expected });
});

describe('a shared bot', () => {
  const worker = (over: object) => [{ id: 'w', retiredAt: null, ...over }] as unknown as CloudWorker[];
  it.each<[string, CloudWorker[], string, string]>([
    ['a worker everyone uses', worker({ projectWide: true }), 'Everyone', 'ready'],
    ['a worker two members use', worker({ grantedMembershipIds: ['a', 'b'] }), '2 members', 'ready'],
    ['a worker one member uses', worker({ grantedMembershipIds: ['a'] }), '1 member', 'ready'],
    ['a worker this person can’t inspect', [], 'Members with access', 'ready'],
    ['a removed worker', worker({ projectWide: true, retiredAt: '2026-12-20' }), 'Everyone', 'retired'],
  ])('names who can use it on %s', (_, cloudWorkers, audience, state) => {
    expect(rows({ shared: [shared as SharedBot], cloudWorkers })[1]).toMatchObject({ audience, state });
  });
});

it('says where to replace a coordinator whose conversation started on another worker', () => {
  expect(rows({ coordinatorWorker: 'studio' })[0]).toMatchObject({ worker: 'Studio', fixed: undefined });
  expect(rows({ coordinatorWorker: 'studio', coordinatorPinned: true })[0]!.fixed).toBe(
    'Your chat with Coordinator is on Studio. Switch to Studio to replace it.',
  );
});
