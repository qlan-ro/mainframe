import { Buffer } from 'node:buffer';
import { expect, it, vi } from 'vitest';
import { REPLAY_BATCH_ENCODING, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { binaryFrame, deflateBatch } from '@qlan-ro/mainframe-client-core/test/synthetic-history';
import { connectedClient } from './acp-client-test-kit';

it('decodes a binary history frame and compressed replay through the desktop client', async () => {
  const { client, socket } = await connectedClient();
  const update: SessionUpdate = { sessionUpdate: 'usage_update', used: 3, size: 10 };
  const compressed = deflateBatch([update]);
  const applied = vi.fn();
  const replayed = vi.fn();
  try {
    client.onSessionUpdate(replayed);
    const page = client.historyPage({ sessionId: 's', before: 'floor' }, applied);
    const { id } = socket.sent[socket.sent.length - 1] as { id: number };
    socket.receive({ jsonrpc: '2.0', id, result: { batchFrames: 1, hasMore: false } });
    socket.onmessage?.({ data: binaryFrame(String(id), 0, 1, 1, compressed) });
    await page;
    expect(applied).toHaveBeenCalledWith(expect.objectContaining({ updates: [update] }));

    socket.receive({
      jsonrpc: '2.0',
      method: '_mainframe.dev/replay_batch',
      params: {
        sessionId: 's',
        count: 1,
        encoding: REPLAY_BATCH_ENCODING,
        data: Buffer.from(compressed).toString('base64'),
      },
    });
    await vi.waitFor(() => expect(replayed).toHaveBeenCalledExactlyOnceWith('s', update));
  } finally {
    client.disconnect();
  }
});
