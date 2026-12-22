/**
 * §facade-protocol streaming — todo #350 task 23, the ACP facade e2e suite.
 *
 * Criteria 3, 4, 5, 9 (unknown cursor), and 11 (client half): chunk/patch-only streaming, a
 * mid-turn prompt held until its insertion, stable item ids between the live stream and
 * `session/resume`, and resume-after-silence convergence. Split out of `facade-protocol.spec.ts` (todo #350,
 * plan task 37, R2.13) — see that file's module doc for the shared harness this describe
 * still follows (one daemon, `E2E_MODE=mock`, no browser `page`).
 */
import { test, expect } from '@playwright/test';
import { startDaemon, stopDaemon, type DaemonHandle } from '../fixtures/daemon.js';
import { createHeadlessProject, cleanupHeadlessProject, type HeadlessProject } from '../helpers/tauri/headless-chat.js';
import { sendJson, collectFrames, collectUntilQuiet, closeSocket } from '../helpers/tauri/raw-ws-client.js';
import {
  START,
  itemCursor,
  promptRequest,
  resumeRequest,
  updates,
  itemId,
  itemIds,
  insertedMessageId,
  connectAndInitialize,
  openSession,
  expectReplayComplete,
  type SessionUpdateFrame,
} from '../helpers/tauri/facade-protocol-support.js';

/** The standard ACP methods a client that opted into no Mainframe extension may receive. */
const STANDARD_METHODS = ['session/update', 'session/request_permission', 'elicitation/create', '$/cancel_request'];

function userMessageIds(frames: SessionUpdateFrame[]): string[] {
  return [...itemIds(frames.filter((f) => f.params?.update?.sessionUpdate === 'user_message'))];
}

test.describe('§facade-protocol streaming', () => {
  let handle: DaemonHandle;
  let project: HeadlessProject;
  let projectPath: string;
  let chatId: string;
  /** Frames captured by the criterion-3/5 test, reused by the resume tests. */
  let liveFrames: SessionUpdateFrame[] = [];

  test.beforeAll(async () => {
    handle = await startDaemon({ recordingKey: 'messaging' });
    project = await createHeadlessProject();
    projectPath = project.projectPath;
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
    cleanupHeadlessProject(project);
  });

  test('criteria 3 + 5: chunk/patch-only streaming, prompt-during-turn, standard methods only', async () => {
    const session = await openSession(projectPath);
    const ws = session.ws;
    chatId = session.sessionId;

    // Both readers attach BEFORE the first prompt. `nextJsonMessage` is a one-shot
    // listener that resolves on whatever frame arrives first, and since T10 spawns
    // the `session/prompt` reply it can trail frames its own request caused — so
    // awaiting the reply that way swallowed the first turn's `user_message` create.
    // The item then appeared only in the resume replay, failing criterion 4's id
    // comparison below. Two listeners on one socket both see every frame, so the
    // reply can be matched by id without costing the stream a frame.
    const collected = collectUntilQuiet(ws, 1_500, 25_000);
    const replies = collectFrames(ws);

    sendJson(ws, promptRequest(3, chatId, 'What is 2 + 2? Reply with just the number.'));
    const first = (await replies.next((f) => f['id'] === 3)) as Record<string, unknown>;
    expect(first['error']).toBeUndefined();

    // Criterion 5: a prompt sent while the first turn runs is held, not refused:
    // its reply arrives once the daemon inserts it, without waiting for its turn.
    sendJson(ws, promptRequest(4, chatId, 'List the files in this project using bash ls.'));
    const held = (await replies.next((f) => f['id'] === 4)) as Record<string, unknown>;
    expect(held['error']).toBeUndefined();
    const frames = (await collected) as SessionUpdateFrame[];
    await closeSocket(ws);

    liveFrames = updates(frames);
    expect(liveFrames.length).toBeGreaterThan(0);

    // Each reply names the user_message its prompt became, in send order.
    expect([insertedMessageId(first), insertedMessageId(held)]).toEqual(userMessageIds(liveFrames));

    // Criterion 5: a client that opted into no Mainframe extension hears only
    // standard ACP methods; queue snapshots and heartbeats are opt-in.
    for (const frame of frames) {
      if (frame.method !== undefined) expect(STANDARD_METHODS).toContain(frame.method);
    }

    // Criterion 3: after an item's first frame no later frame repeats its full
    // accumulated content — per message id at most ONE content-carrying
    // upsert, and per tool call at most one frame re-stating rawInput
    // (omitted = unchanged in the patch grammar).
    const contentUpserts = new Map<string, number>();
    const rawInputFrames = new Map<string, number>();
    for (const frame of liveFrames) {
      const update = frame.params?.update;
      const id = itemId(frame);
      if (update === undefined || id === undefined) continue;
      if (['agent_message', 'user_message', 'agent_thought'].includes(update.sessionUpdate ?? '') && update.content) {
        contentUpserts.set(id, (contentUpserts.get(id) ?? 0) + 1);
      }
      if (update.sessionUpdate === 'tool_call_update' && update.rawInput !== undefined) {
        rawInputFrames.set(id, (rawInputFrames.get(id) ?? 0) + 1);
      }
    }
    for (const [id, count] of contentUpserts) {
      expect(count, `message ${id} must not re-send full content`).toBe(1);
    }
    for (const [id, count] of rawInputFrames) {
      expect(count, `tool call ${id} must not re-send rawInput`).toBe(1);
    }
  });

  test('criterion 4: item ids are stable between the live stream and session/resume', async () => {
    const ws = await connectAndInitialize();
    // The collector attaches BEFORE the request, for the reason the criteria-3
    // test above documents: the replay precedes its reply, so a reader
    // attached on the reply would miss it.
    const collected = collectUntilQuiet(ws, 1_500, 15_000);
    sendJson(ws, resumeRequest(2, chatId, projectPath, START));

    const resumed = await collected;
    await closeSocket(ws);
    expectReplayComplete(resumed, chatId, 2);
    const replayFrames = updates(resumed);

    const liveIds = itemIds(liveFrames);
    const replayIds = itemIds(replayFrames);
    expect(liveIds.size).toBeGreaterThan(0);
    expect(replayIds).toEqual(liveIds);
  });

  test('criterion 11 (client half) + criterion 9 (unknown cursor): resume-after-silence converges', async () => {
    // A client that went silent (missed heartbeats, dropped socket) converges
    // by resuming from its last item — only post-cursor items are replayed.
    const orderedIds = [...itemIds(liveFrames)];
    expect(orderedIds.length).toBeGreaterThan(1);
    const cursorId = orderedIds[0];

    const ws = await connectAndInitialize();
    const replies = collectFrames(ws);
    const partial = collectUntilQuiet(ws, 1_500, 15_000);
    sendJson(ws, resumeRequest(2, chatId, projectPath, itemCursor(cursorId!)));
    const reply = (await replies.next((f) => f['id'] === 2)) as {
      result?: { _meta?: Record<string, { fullReplay?: boolean }> };
    };
    expect(reply.result?._meta?.['_mainframe.dev']?.fullReplay).toBeUndefined();

    const partialCapture = await partial;
    expectReplayComplete(partialCapture, chatId, 2);
    const partialFrames = updates(partialCapture);
    const partialIds = itemIds(partialFrames);
    // A cursor at item 0 replays every later item; an empty set would make the
    // two checks below vacuously true, so pin the count first.
    expect(partialIds.size).toBe(orderedIds.length - 1);
    expect(partialIds.has(cursorId!)).toBe(false);
    for (const id of partialIds) expect(itemIds(liveFrames)).toContain(id);

    // Unknown cursor: full replay, flagged, no error (criterion 9's fallback).
    const full = collectUntilQuiet(ws, 1_500, 15_000);
    sendJson(ws, resumeRequest(3, chatId, projectPath, itemCursor('no-such-item')));
    const fullReply = (await replies.next((f) => f['id'] === 3)) as {
      result?: { _meta?: Record<string, { fullReplay?: boolean }> };
    };
    expect(fullReply.result?._meta?.['_mainframe.dev']?.fullReplay).toBe(true);
    const fullCapture = await full;
    await closeSocket(ws);
    // A cursor fallback is still a successful reply, so it is closed the same way.
    expectReplayComplete(fullCapture, chatId, 3);
    const fullFrames = updates(fullCapture);
    expect(itemIds(fullFrames)).toEqual(itemIds(liveFrames));
  });
});
