import { expect, it, vi } from 'vitest';
import type { CloudTransport } from '../../src/api/cloud';
import type { SharedBot } from '../../src/api/cloud-bots';
import type { BotLink } from '../../src/api/shared-bot-link';
import { sharedBotVoiceSource } from '../../src/voice/shared-bot-source';
import { settle } from './fakes';

const bot = { id: 'designer', name: 'Designer', workerName: 'Build server', audienceRevision: 1 } as SharedBot;

function shared(cloud: { sharedBotVoice: boolean; bots: SharedBot[] }) {
  const transport: CloudTransport = async ({ path }) => ({
    status: 200,
    body: {
      data: path.endsWith('/settings') ? { sharedBotVoice: cloud.sharedBotVoice, revision: 3 } : cloud.bots,
    },
  });
  const links: { closed: boolean; sent: string[] }[] = [];
  const connect = () => {
    const link = { closed: false, sent: [] as string[] };
    links.push(link);
    return {
      sessions: vi.fn(async () => [{ id: 's1', kind: 'direct', membershipId: 'mem-olivia' }]),
      session: vi.fn(async () => ({ id: 's1', running: false, rows: [] })),
      send: async ({ requestId }: { requestId: string }) => {
        if (link.closed) throw new Error('closed');
        link.sent.push(requestId);
        return { id: 's1' };
      },
      stop: vi.fn(),
      close: () => void (link.closed = true),
    } as unknown as BotLink;
  };
  const project = { id: 'north', membershipId: 'mem-olivia' };
  const readers = ({ workerName }: SharedBot) => `Everyone with access to ${workerName}`;
  return { links, source: sharedBotVoiceSource({ transport, project, bot, connect, readers }) };
}

it('asks Cloud each time whether the owner allows voice, and who reads the chat', async () => {
  const cloud = { sharedBotVoice: false, bots: [{ ...bot, audienceRevision: 7 }] };
  const { source } = shared(cloud);
  expect(await source.allowed()).toBe(false);
  cloud.sharedBotVoice = true;
  expect(await source.allowed()).toBe(true);
  expect(await source.audience()).toEqual({ revision: 7, readers: 'Everyone with access to Build server' });
  cloud.bots = [];
  await expect(source.audience()).rejects.toThrow('no longer shared');
});

it('can still send an unconfirmed message again after the session that followed the chat has ended', async () => {
  const { links, source } = shared({ sharedBotVoice: true, bots: [bot] });
  const states: string[] = [];
  const leave = source.subscribe(() => states.push(source.getState().status));
  await settle();
  expect(states).toEqual(['ready']);
  leave();
  expect(links[0]!.closed).toBe(true);
  await source.link.send({ kind: 'direct', question: 'Hello', requestId: 'r1', audienceRevision: 1 });
  expect(links.slice(1)).toEqual([{ closed: true, sent: ['r1'] }]);
});
