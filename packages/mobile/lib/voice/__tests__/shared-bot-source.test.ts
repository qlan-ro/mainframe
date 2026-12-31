import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { TargetEvent } from '@qlan-ro/mainframe-client-core/voice/ports';
import type { Account } from '../../cloud/account';
import type { SharedProject } from '../../shared-bots/directory';

const edge = vi.hoisted(() => ({ fetch: (async () => new Response()) as typeof fetch }));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => edge.fetch(...args) }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-router', () => ({ router: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));

vi.stubEnv('EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN', 'workers.example');
const { sharedBotSubject } = await import('../shared-bot-subject');
const { useVoiceUi } = await import('../voice-session');

const bot = { id: 'b1', projectId: 'p1', workerId: 'w1', name: 'Iris', audienceRevision: 1 } as SharedBot;
const person = (membershipId: string, name: string) => ({ membershipId, name, id: name, role: 'member' as const });
const entry = {
  project: { id: 'p1', membershipId: 'mine', role: 'member', name: 'Garden' },
  bots: [bot],
  members: [person('mine', 'James'), person('hers', 'Olivia')],
  workers: [{ id: 'w1', name: 'Shed', grantedMembershipIds: ['mine', 'hers'] }],
} as unknown as SharedProject;

interface Conversation {
  membershipId: string;
  kind: 'direct' | 'consult';
  updatedAt: string;
  rows: { role: string; text: string; complete: boolean }[];
}
const said = (role: string, text: string) => ({ role, text, complete: true });
const conversation = (membershipId: string, kind: Conversation['kind'], updatedAt: string): Conversation => ({
  membershipId,
  kind,
  updatedAt,
  rows: [],
});

/** Cloud and the bot's worker, as the phone reaches them. */
let cloud: { bots: SharedBot[]; access: number; tickets: number; released: number };
let sessions: Record<string, Conversation>;
let messages: Record<string, unknown>[];

const data = (value: unknown) => ({ status: 200, body: { data: value } });
async function transport({ path }: CloudRequest) {
  if (path.endsWith('/shared-bots')) return data(cloud.bots);
  if (path.endsWith('/settings')) return data({ sharedBotVoice: true, revision: 1 });
  if (path.endsWith('/release')) return data({ released: ++cloud.released });
  if (cloud.access !== 200) return { status: cloud.access, body: { error: 'No access', code: 'forbidden' } };
  return data({ ticket: `t${++cloud.tickets}`, expiresAt: '2100-01-01T00:00:00Z', botId: 'b1' });
}

async function atWorker(url: string, init: RequestInit): Promise<Response> {
  const reply = (value: unknown) => new Response(JSON.stringify({ data: value }));
  if (init.signal?.aborted) throw new Error('closed');
  if (cloud.access !== 200) return new Response('{}', { status: 403 });
  const { pathname } = new URL(url);
  if (pathname === '/shared-bot/messages') {
    const message = JSON.parse(init.body as string) as { question: string };
    messages.push(message);
    sessions.mine ??= conversation('mine', 'direct', '2026-01-01');
    sessions.mine.rows.push(said('user', message.question), said('assistant', 'For James.'));
    return reply({ id: 'mine' });
  }
  const id = pathname.split('/')[3];
  const summary = ([key, { rows: _, ...session }]: [string, Conversation]) => ({ id: key, ...session });
  if (!id) return reply(Object.entries(sessions).map(summary));
  return reply({ ...summary([id, sessions[id]!]), rows: sessions[id]!.rows, running: false, revision: 'r' });
}

beforeEach(() => {
  vi.useFakeTimers();
  cloud = { bots: [bot], access: 200, tickets: 0, released: 0 };
  sessions = {};
  messages = [];
  edge.fetch = atWorker as typeof fetch;
});
afterEach(() => void vi.useRealTimers());

const pass = (ms = 10) => vi.advanceTimersByTimeAsync(ms);
const replies = (events: TargetEvent[]) => [
  ...new Set(events.flatMap((event) => (event.type === 'reply' ? [event.reply.text] : []))),
];

async function talk() {
  const events: TargetEvent[] = [];
  const target = await sharedBotSubject({ transport } as unknown as Account, entry, bot, 'draft').target();
  const audience = await target.audience!();
  const leave = target.follow((event) => events.push(event));
  await pass();
  return { events, target, audience, leave };
}

it('names everyone who can read what is said', async () => {
  const { audience } = await talk();
  expect(audience).toEqual({ revision: 1, readers: 'Everyone with access to Shed: James and Olivia' });
});

it('shows the bot with its project while you talk, and is spoken to by its name', () => {
  const subject = sharedBotSubject({ transport } as unknown as Account, entry, bot, 'draft');
  expect(subject).toMatchObject({ name: 'Garden / Iris', speaker: 'Iris' });
});

it('follows only the person’s own conversation while others write to the same bot', async () => {
  sessions = {
    hers: { ...conversation('hers', 'direct', '2026-03-01'), rows: [said('user', 'Water the figs')] },
    consult: conversation('mine', 'consult', '2026-02-01'),
  };
  const { events, target } = await talk();
  expect(await target.send('Water the figs', 'k1')).toEqual({ kind: 'sent' });
  sessions.hers!.rows.push(said('assistant', 'For Olivia.'));
  sessions.consult!.rows.push(said('user', 'Water the figs'), said('assistant', 'For a consult.'));
  await pass(20_000);
  expect(replies(events)).toEqual(['For James.']);
});

it('says that the worker is offline until it answers again', async () => {
  const online = () => useVoiceUi.getState().workerOnline;
  await talk();
  expect(online()).toBe(true);
  edge.fetch = () => Promise.reject(new Error('unreachable'));
  await pass(6_000);
  expect(online()).toBe(false);
  edge.fetch = atWorker as typeof fetch;
  await pass(6_000);
  expect(online()).toBe(true);
});

it('ends voice once when access ends, and stops asking', async () => {
  const { events } = await talk();
  cloud.access = 403;
  await pass(6_000);
  expect(events.filter(({ type }) => type === 'access-lost')).toHaveLength(1);
  edge.fetch = () => Promise.reject(new Error('asked again'));
  events.length = 0;
  await pass(60_000);
  expect(events).toEqual([]);
});

it.each<[string, () => void, string]>([
  ['the bot was removed', () => (cloud.bots = []), 'returned'],
  ['more people can read it', () => (cloud.bots = [{ ...bot, audienceRevision: 2 }]), 'audience-changed'],
])('gives the words back unsent when %s', async (_, change, kind) => {
  const { target } = await talk();
  change();
  expect(await target.send('A secret', 'k1')).toEqual({ kind });
  expect(messages).toEqual([]);
});

it('does not start with a bot that was removed', async () => {
  cloud.bots = [];
  await expect(talk()).rejects.toThrow('no longer shared with you');
});

it('can send words again after voice ended, and leaves no ticket behind', async () => {
  const { target, leave } = await talk();
  leave();
  expect(await target.send('Once more', 'k1')).toEqual({ kind: 'sent' });
  expect(messages).toMatchObject([{ requestId: 'k1', question: 'Once more', audienceRevision: 1 }]);
  await pass(60_000);
  expect(cloud.released).toBe(cloud.tickets);
});
