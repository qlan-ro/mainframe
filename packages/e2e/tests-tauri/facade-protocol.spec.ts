/**
 * §facade-protocol — todo #350 task 23, the ACP facade e2e suite.
 *
 * Connects directly to `/acp/{profile}` over a raw WS client (no browser `page` — these are
 * protocol invariants, not DOM behaviors) against a real spawned daemon in E2E_MODE=mock.
 * The live route dispatches the full facade: `session/prompt`/`session/cancel` through the
 * `ChatManager` prompt port, `session/resume` replay with stream seeding, and permission
 * gates (`mainframe-server/src/acp_ws/`).
 *
 * One daemon per describe: the mock adapter replays `E2E_RECORDING_KEY` per spawned session
 * and each fresh chat consumes the next fixture index (`{key}.{n}.ndjson`), so criteria that
 * need different recordings get their own daemon, and tests inside a describe share one
 * chat's single recording in order.
 *
 * The streaming describe (criteria 3, 4, 5, 9, 11 client-half) moved to
 * `facade-protocol-streaming.spec.ts` (todo #350, plan task 37, R2.13) — this file kept the
 * handshake, gates, and retry describes. Both files share their request builders and frame
 * helpers via `helpers/tauri/facade-protocol-support.ts`. Sessions come from ACP `session/new`
 * in the project's root, which also makes them active on the creating connection.
 */
import { test, expect } from '@playwright/test';
import { startDaemon, stopDaemon, type DaemonHandle } from '../fixtures/daemon.js';
import { createHeadlessProject, cleanupHeadlessProject, type HeadlessProject } from '../helpers/tauri/headless-chat.js';
import {
  openSocket,
  sendJson,
  nextJsonMessage,
  replyTo,
  collectUntilQuiet,
  collectFrames,
  closeSocket,
} from '../helpers/tauri/raw-ws-client.js';
import {
  PROFILE,
  START,
  initializeRequest,
  promptRequest,
  resumeRequest,
  updates,
  itemId,
  connectAndInitialize,
  openSession,
  mainframeCapabilities,
  expectReplayComplete,
  type SessionUpdateFrame,
} from '../helpers/tauri/facade-protocol-support.js';

interface ErrorReply {
  error?: { code?: number; message?: string; data?: { requested?: number; supported?: number[] } };
}

test.describe('§facade-protocol handshake', () => {
  let handle: DaemonHandle;

  test.beforeAll(async () => {
    handle = await startDaemon({});
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
  });

  // ── criterion 1: version handshake, every branch ────────────────────────────

  test('criterion 1: initialize at the pinned version returns standard session capabilities', async () => {
    const ws = await openSocket(`/acp/${PROFILE}`);
    sendJson(ws, initializeRequest(1));
    const reply = await replyTo(ws, 1);
    await closeSocket(ws);

    const result = reply['result'] as {
      protocolVersion?: number;
      capabilities?: { session?: Record<string, unknown> };
    };
    expect(result.protocolVersion).toBe(2);
    expect(result.capabilities?.session?.['title']).toEqual({});
    expect(result.capabilities?.session?.['delete']).toEqual({});
    // A plain client did not ask for turn rows, so none are advertised.
    expect(mainframeCapabilities(reply)?.['turnRows']).toBeUndefined();
  });

  test('criterion 1: a version below 2 gets a structured error, a newer one negotiates down', async () => {
    const ws = await openSocket(`/acp/${PROFILE}`);
    sendJson(ws, { ...initializeRequest(1), params: { protocolVersion: 1, info: { name: 'e2e', version: '0' } } });
    const errorReply = (await nextJsonMessage(ws)) as ErrorReply;
    expect(errorReply.error?.code).toBe(-32022);
    expect(errorReply.error?.data).toEqual({ requested: 1, supported: [2] });

    sendJson(ws, { ...initializeRequest(2), params: { protocolVersion: 99, info: { name: 'e2e', version: '0' } } });
    const okReply = (await nextJsonMessage(ws)) as { result?: { protocolVersion?: number } };
    await closeSocket(ws);
    expect(okReply.result?.protocolVersion).toBe(2);
  });

  // ── criterion 2: malformed frame + unknown method, connection stays open ────

  test('criterion 2: a malformed frame gets a parse error, connection stays open', async () => {
    const ws = await openSocket(`/acp/${PROFILE}`);
    ws.send('{not json');
    const errorReply = (await nextJsonMessage(ws)) as ErrorReply;
    expect(errorReply.error?.code).toBe(-32700);

    sendJson(ws, initializeRequest(1));
    const okReply = (await nextJsonMessage(ws)) as { result?: unknown };
    await closeSocket(ws);
    expect(okReply.result).toBeDefined();
  });

  // Two refusals, not one: the negotiation gate answers every method but
  // `initialize` before the dispatcher sees the frame, so an unknown method is
  // method-not-found only AFTER a completed handshake. Pinning both halves
  // fails a daemon that lost the gate.
  test('criterion 2: an unknown method is refused as initialize-required before the handshake, and method-not-found after it', async () => {
    const ws = await openSocket(`/acp/${PROFILE}`);

    sendJson(ws, { jsonrpc: '2.0', id: 1, method: 'not/a/real/method', params: {} });
    const gated = (await nextJsonMessage(ws)) as ErrorReply;
    expect(gated.error?.code).toBe(-32600);
    expect(gated.error?.message).toBe('initialize required');

    sendJson(ws, initializeRequest(2));
    const okReply = (await nextJsonMessage(ws)) as { result?: unknown };
    expect(okReply.result).toBeDefined();

    sendJson(ws, { jsonrpc: '2.0', id: 3, method: 'not/a/real/method', params: {} });
    const reply = (await nextJsonMessage(ws)) as ErrorReply;
    await closeSocket(ws);
    expect(reply.error?.code).toBe(-32601);
    expect(reply.error?.message).toContain('not/a/real/method');
  });

  // ── criterion 11, daemon half: heartbeat is opt-in ──────────────────────────

  test('criterion 11 (daemon half): a heartbeat reaches the connection that opted in, and never a plain one', async () => {
    // Above the in-test budget: a backstop under an in-test wait reports a timeout
    // instead of the real failure.
    test.setTimeout(50_000);
    const plain = await connectAndInitialize();
    const ws = await openSocket(`/acp/${PROFILE}`);
    sendJson(ws, initializeRequest(1, { heartbeat: true }));
    const advertisedMs = mainframeCapabilities(await replyTo(ws, 1))?.['heartbeatIntervalMs'] as number | undefined;
    expect(advertisedMs).toBeGreaterThan(0);

    // Production cadence (15s): the spawned daemon has no test-only knob. Two
    // intervals plus slack still fails a daemon that never ticks.
    const budgetMs = 2 * (advertisedMs ?? 15_000) + 5_000;
    const plainFrames = collectUntilQuiet(plain, budgetMs, budgetMs);
    const heartbeat = (await nextJsonMessage(ws, budgetMs)) as { method?: string; params?: { sequence?: number } };
    await closeSocket(ws);
    expect(heartbeat.method).toBe('_mainframe.dev/heartbeat');
    expect(heartbeat.params?.sequence).toBe(1);

    const unsolicited = (await plainFrames) as { method?: string }[];
    await closeSocket(plain);
    expect(unsolicited.map((f) => f.method)).not.toContain('_mainframe.dev/heartbeat');
  });
});

test.describe('§facade-protocol gates', () => {
  let handle: DaemonHandle;
  let project: HeadlessProject;

  test.beforeAll(async () => {
    handle = await startDaemon({ recordingKey: 'permissions-interactive' });
    project = await createHeadlessProject();
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
    cleanupHeadlessProject(project);
  });

  test('criterion 9: session/resume redelivers an open permission gate after its reply', async () => {
    test.setTimeout(45_000);
    const { ws, sessionId } = await openSession(project.projectPath);
    const frames = collectFrames(ws);
    sendJson(ws, promptRequest(3, sessionId, 'Create a file at /tmp/mf-e2e-test.txt with content "hello"'));

    // The recording stops at an open Write gate; wait for its live delivery.
    const liveGate = (await frames.next((f) => f['method'] === 'session/request_permission')) as SessionUpdateFrame;
    expect(liveGate.params?.sessionId).toBe(sessionId);

    // The client "reconnects": a second connection replays and gets the
    // still-open gate redelivered under the same request id.
    const ws2 = await connectAndInitialize();
    sendJson(ws2, resumeRequest(2, sessionId, project.projectPath, START));
    const replayFrames = (await collectUntilQuiet(ws2, 1_500, 15_000)) as SessionUpdateFrame[];
    await closeSocket(ws);
    await closeSocket(ws2);

    const markerIndex = expectReplayComplete(replayFrames, sessionId, 2);
    expect(updates(replayFrames.slice(0, markerIndex)).length).toBeGreaterThan(0);
    expect(replayFrames[markerIndex + 1]?.params?.update?.state).toBe('requires_action');

    // The gate is not history: it follows the reply, once the client holds the session.
    const replyIndex = replayFrames.findIndex((f) => f.id === 2 && f.method === undefined);
    const redelivered = replayFrames.filter((f) => f.method === 'session/request_permission');
    expect(redelivered, 'resume must redeliver the open gate once').toHaveLength(1);
    expect(redelivered[0]!.id).toEqual(liveGate.id);
    expect(replayFrames.indexOf(redelivered[0]!)).toBeGreaterThan(replyIndex);
  });
});

test.describe('§facade-protocol retry', () => {
  let handle: DaemonHandle;
  let project: HeadlessProject;

  test.beforeAll(async () => {
    handle = await startDaemon({ recordingKey: 'retry' });
    project = await createHeadlessProject();
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
    cleanupHeadlessProject(project);
  });

  test('criterion 7: a replayed api_retry surfaces as a retry-marked patch, not a duplicate item', async () => {
    const { ws, sessionId } = await openSession(project.projectPath);
    sendJson(ws, promptRequest(3, sessionId, 'Trigger a retry then finish'));
    const frames = updates(await collectUntilQuiet(ws, 1_500, 20_000));
    await closeSocket(ws);

    // A plain client still gets the marker: it rides the next content-carrying
    // upsert's namespaced _meta, not the opt-in retry_status notification.
    const marked = frames.find((f) => f.params?.update?._meta?.['_mainframe.dev']?.attempt !== undefined);
    expect(marked, 'a retry marker must appear on the stream').toBeDefined();
    expect(marked?.params?.update?._meta?.['_mainframe.dev']?.attempt).toBe(1);
    expect(marked?.params?.update?._meta?.['_mainframe.dev']?.reason).toBe('overloaded_error');

    // No duplicated items: content-carrying upserts stay unique per item.
    const contentUpserts = new Map<string, number>();
    for (const frame of frames) {
      const update = frame.params?.update;
      const id = itemId(frame);
      if (update === undefined || id === undefined) continue;
      if (['agent_message', 'user_message', 'agent_thought'].includes(update.sessionUpdate ?? '') && update.content) {
        contentUpserts.set(id, (contentUpserts.get(id) ?? 0) + 1);
      }
    }
    for (const [id, count] of contentUpserts) {
      expect(count, `item ${id} must appear once, not duplicated`).toBe(1);
    }
  });
});
