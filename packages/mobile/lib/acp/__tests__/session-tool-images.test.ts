import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DisplayContent, SessionUpdate } from '@qlan-ro/mainframe-types';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, idle, replayReply } from './session-kit';

const REF = '/api/chats/chat_1/tool-result/toolu_1/images/0?v=0123456789abcdef';

const screenshot = (image: { data: string; uri?: string }): SessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'toolu_1',
  title: 'Read',
  kind: 'read',
  status: 'completed',
  rawInput: { file_path: '/tmp/shot.png' },
  content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', ...image } }],
  _meta: { '_mainframe.dev': { containerId: 'turn' } },
});

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  sink = fakeSink();
  session = new ChatSession('chat_1', sink);
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function replay(update: SessionUpdate, capabilities: Record<string, boolean>): Promise<DisplayContent[]> {
  client.mainframeCapabilities = { replayComplete: true, ...capabilities };
  client.resume.mockResolvedValue(replayReply(1));
  await session.attach(client);
  client.emitUpdate('chat_1', update);
  client.emitUpdate('chat_1', idle());
  client.emitReplayComplete('chat_1');
  client.emitQueueState('chat_1', []);
  const messages = sink.setMessages.mock.lastCall![0] as Array<{ content: DisplayContent[] }>;
  return messages[0]!.content;
}

const imagesOf = (content: DisplayContent[]) => (content[0] as { result?: { images?: unknown } }).result?.images;

describe('deferred tool-result images', () => {
  it('shows a reference as an image to fetch once the daemon advertised lazyToolImages', async () => {
    const content = await replay(screenshot({ data: '', uri: REF }), { lazyToolImages: true });
    expect(imagesOf(content)).toEqual([{ mediaType: 'image/png', data: '', uri: REF }]);
  });

  it('shows inline pixels from a daemon that advertised lazyToolImages', async () => {
    const content = await replay(screenshot({ data: 'AAAA' }), { lazyToolImages: true });
    expect(imagesOf(content)).toEqual([{ mediaType: 'image/png', data: 'AAAA' }]);
  });

  it('shows inline pixels from a daemon without the capability', async () => {
    const content = await replay(screenshot({ data: 'AAAA' }), {});
    expect(imagesOf(content)).toEqual([{ mediaType: 'image/png', data: 'AAAA' }]);
  });

  it('does not treat a reference as an image when the daemon never advertised lazyToolImages', async () => {
    const content = await replay(screenshot({ data: '', uri: REF }), {});
    expect(imagesOf(content)).toBeUndefined();
  });
});
