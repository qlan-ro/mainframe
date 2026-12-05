import { PINNED_PROTOCOL_VERSION } from '@qlan-ro/mainframe-types';

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AcpFacadeClient } from '@qlan-ro/mainframe-client-core';
import { AcpTranscriptStore } from '@qlan-ro/mainframe-client-core/controller/acp-transcript-store';
import { TranscriptConverter } from '@qlan-ro/mainframe-client-core/transcript/view-model/convert-acp-item';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import type { TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type {
  TranscriptMessage,
  TranscriptMessageLike,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';

const sessionId = 'fictional-garden';
const createdAt = new Date(0);

function unit({ messageId, part }: TurnUnit) {
  return [messageId, part.type, part.type === 'text' ? part.text : null];
}

function normalizeMessages(messages: TranscriptMessageLike[]): TranscriptMessage[] {
  return messages.map((like) => {
    if (like.id === undefined) throw new Error('Converted message is missing its ID');
    return {
      ...like,
      id: like.id,
      createdAt: like.createdAt ?? createdAt,
      metadata: { custom: like.metadata?.custom ?? {} },
      status: like.status ?? { type: 'complete', reason: 'unknown' },
      content: typeof like.content === 'string' ? [{ type: 'text', text: like.content }] : like.content,
    };
  });
}

function model(store: AcpTranscriptStore) {
  const converter = new TranscriptConverter(normalizeMessages);
  const messages = normalizeMessages(converter.convert(store.accumulator.itemsInOrder, () => createdAt));
  const { turns, slices, runningKey } = buildTurns(messages, {
    rootThreadId: sessionId,
    ancestors: [],
    pendingToolIds: new Set(),
    rows: store.turnRows,
  });
  return {
    runningKey: runningKey ?? null,
    turns: [...turns.values()].map(({ key, running, ended, durationMs, lastMessageId }) => ({
      key,
      running,
      ended: ended ?? null,
      durationMs: durationMs ?? null,
      lastMessageId,
    })),
    slices: [...slices.values()].map(({ messageId, turnKey, header, footer, work, markers, answer }) => ({
      messageId,
      turnKey,
      header,
      footer,
      work: work.map(unit),
      markers: markers.map(unit),
      answer: answer.map(unit),
    })),
  };
}

async function connect(client: AcpFacadeClient, socket: FakeSocket) {
  const connecting = client.connect();
  socket.open();
  await Promise.resolve();
  socket.receive({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: PINNED_PROTOCOL_VERSION, info: { name: 'fixture-daemon', version: '1' } },
  });
  await connecting;
}

async function replay(name: string, full: boolean) {
  const recording = readFileSync(new URL(`./fixtures/acp-replay/${name}.ndjson`, import.meta.url), 'utf8');
  const frames = recording
    .trimEnd()
    .split('\n')
    .map((line): unknown => JSON.parse(line));
  const store = new AcpTranscriptStore(() => ({ strictCreation: true }));
  const stage = store.openStage(full);
  const socket = new FakeSocket();
  const client = new AcpFacadeClient(
    {
      url: () => 'ws://fictional.invalid',
      createSocket: () => socket,
      clientInfo: { name: 'replay-test', version: '1' },
    },
    runtime,
  );
  const outcomes: string[] = [];
  client.onSessionUpdate((id, update) => {
    if (id === sessionId) outcomes.push(store.apply(update, stage).kind);
  });
  client.onTurnRow((id, row) => {
    if (id === sessionId) store.applyTurnRow(row, stage);
  });
  let completed = false;
  client.onReplayComplete((id, aborted) => {
    if (id !== sessionId || aborted) return;
    const published = store.publish(stage);
    if (!full) expect(published).toBeNull();
    completed = true;
  });
  try {
    await connect(client, socket);
    for (const frame of frames.slice(0, -1)) socket.receive(frame);
    const beforeComplete = model(store);
    socket.receive(frames.at(-1));
    expect(completed).toBe(true);
    expect(outcomes).not.toContain('needs-replay');
    return { beforeComplete, afterComplete: model(store), turnRows: store.turnRows };
  } finally {
    client.disconnect();
  }
}

describe('ACP recordings through the shared turn model', () => {
  it('preserves initial facts and itemsBefore when publishing a continued turn', async () => {
    const { beforeComplete, afterComplete, turnRows } = await replay('continued-turn', true);
    expect(turnRows.get('turn:seed')).toMatchObject({
      itemsBefore: 1,
      facts: { end: 'finished', durationMs: 120 },
    });
    expect(beforeComplete).toEqual({ runningKey: null, turns: [], slices: [] });
    const key = '["fictional-garden",[],"steps"]';
    expect(afterComplete).toEqual({
      runningKey: null,
      turns: [{ key, running: false, ended: 'finished', durationMs: 120, lastMessageId: 'reply' }],
      slices: [
        {
          messageId: 'steps',
          turnKey: key,
          header: true,
          footer: false,
          work: [['steps', 'text', 'Check the soil.']],
          markers: [],
          answer: [],
        },
        {
          messageId: 'reply',
          turnKey: key,
          header: false,
          footer: true,
          work: [],
          markers: [],
          answer: [['reply', 'text', 'Plant two seeds.']],
        },
      ],
    });
  });

  it('joins a replayed chunk to its assistant answer in the visible turn', async () => {
    const { beforeComplete, afterComplete } = await replay('cursor-replay', false);
    const key = '["fictional-garden",[],"reply"]';
    expect(afterComplete).toEqual({
      runningKey: null,
      turns: [{ key, running: false, ended: null, durationMs: null, lastMessageId: 'reply' }],
      slices: [
        {
          messageId: 'reply',
          turnKey: key,
          header: false,
          footer: true,
          work: [],
          markers: [],
          answer: [['reply', 'text', 'There are two.']],
        },
      ],
    });
    expect(beforeComplete).toEqual(afterComplete);
  });
});
