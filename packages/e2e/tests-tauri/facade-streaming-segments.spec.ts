/**
 * §facade-streaming-segments — long-chat and streaming plan G-final
 * (`docs/plans/2026-10-01-long-chat-and-streaming.md`), spec Decisions 37–40.
 *
 * The `text-tool-text-stream` recording streams a text partial under the API
 * message id `msg_S`, commits it with a `Read` tool use, returns the tool
 * result, streams a second text partial, commits it, and ends the turn.
 * `mockMaxDelayMs` widens the mock's 120ms replay clamp so every partial and
 * commit lands in its own 100ms facade throttle window. Otherwise the
 * `streaming` create would merge into the commit and never reach the wire.
 *
 * Harness note: the mock adapter cannot attach a vendor id to `onMessage`
 * (`MessageMetadata.vendor_id` is `#[serde(skip)]`), so a committed message gets
 * a minted id rather than `msg_S`. The overlay for `msg_S` is therefore cleared
 * at the commit, and the turn's container is the minted id `C`. With the Claude
 * adapter `C === msg_S`. The assertions below hold either way: they key the
 * segment order off the tool call's own `containerId`, and they check the final
 * live item list, not a hardcoded id list.
 *
 *   - wire half (raw `/acp/{profile}` socket): every item's first frame, and only
 *     that frame, carries `created: true` (D37); each overlay-backed create
 *     carries `streaming: true` and a later frame for that item drops it (D39);
 *     the surviving items are two numbered text segments around the Read call; a resume from
 *     `start` replays that same list and closes with the standard `replay_complete`
 *     before its reply.
 *   - UI half: one assistant message renders text, the Read row, then text.
 */
import { test, expect } from '@playwright/test';
import { startDaemon, stopDaemon, type DaemonHandle } from '../fixtures/daemon.js';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createHeadlessProject, cleanupHeadlessProject, type HeadlessProject } from '../helpers/tauri/headless-chat.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { chatThread } from '../helpers/tauri/page-objects.js';
import { sendJson, collectFrames, collectUntilQuiet, closeSocket } from '../helpers/tauri/raw-ws-client.js';
import {
  START,
  promptRequest,
  resumeRequest,
  updates,
  itemId,
  mainframeMeta,
  connectAndInitialize,
  openSession,
  expectReplayComplete,
  type SessionUpdateFrame,
} from '../helpers/tauri/facade-protocol-support.js';
import { openWork, toolRow } from '../helpers/tauri/transcript.js';

/** Wide enough that the recording's 300 / 800 / 1200 / 1600 / 2200ms marks stay distinct. */
const MOCK_MAX_DELAY_MS = 3_000;
const PROMPT = 'Read index.ts, then tell me what it exports';
const READ_TOOL_ID = 'tool:toolu_e2e_stream_read';
const OVERLAY_ID = 'message:0:top:msg_S';
const SEGMENT_ONE = 'SEGMENT-ONE: reading index.ts first.';
const SEGMENT_TWO = 'SEGMENT-TWO: the file exports one greeting constant.';

const MESSAGE_UPDATES = ['agent_message', 'user_message', 'agent_thought'];

/** A message upsert whose content is the empty list: the client deletes the item (T23). */
function isClear(frame: SessionUpdateFrame): boolean {
  const update = frame.params?.update;
  return (
    MESSAGE_UPDATES.includes(update?.sessionUpdate ?? '') &&
    Array.isArray(update?.content) &&
    update.content.length === 0
  );
}

/** Item ids alive after applying `frames` in order: created on `created`, removed on a clear. */
function liveItemIds(frames: SessionUpdateFrame[]): string[] {
  const alive: string[] = [];
  for (const frame of frames) {
    const id = itemId(frame);
    if (id === undefined) continue;
    if (isClear(frame)) {
      if (alive.includes(id)) alive.splice(alive.indexOf(id), 1);
    } else if (mainframeMeta(frame)?.created === true && !alive.includes(id)) alive.push(id);
  }
  return alive;
}

test.describe('§facade-streaming-segments (wire)', () => {
  let handle: DaemonHandle;
  let project: HeadlessProject;
  let chatId: string;
  let liveFrames: SessionUpdateFrame[];

  test.beforeAll(async () => {
    handle = await startDaemon({ recordingKey: 'text-tool-text-stream', mockMaxDelayMs: MOCK_MAX_DELAY_MS });
    project = await createHeadlessProject();
    const { ws, sessionId } = await openSession(project.projectPath);
    chatId = sessionId;
    sendJson(ws, promptRequest(3, chatId, PROMPT));
    liveFrames = updates(await collectUntilQuiet(ws, 1_800, 30_000));
    await closeSocket(ws);
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
    cleanupHeadlessProject(project);
  });

  test('creation markers, streaming status and text segments around a tool call', async () => {
    // D37: an item's first frame carries `created: true`, and no other frame does.
    const seen = new Set<string>();
    for (const frame of liveFrames) {
      const id = itemId(frame);
      if (id === undefined) continue;
      const created = mainframeMeta(frame)?.created === true;
      expect(created, `${frame.params?.update?.sessionUpdate} for ${id}: created only on the first frame`).toBe(
        !seen.has(id),
      );
      seen.add(id);
    }

    // D39: the overlay item is created as streaming, and so is the second text
    // segment. Each loses the flag on a later frame (a meta change, or a clear).
    const streamingCreates = liveFrames.filter((f) => mainframeMeta(f)?.streaming === true);
    expect(streamingCreates.map(itemId)).toContain(OVERLAY_ID);
    for (const create of streamingCreates) {
      const id = itemId(create)!;
      expect(mainframeMeta(create)?.created, `${id}: streaming rides the create`).toBe(true);
      const later = liveFrames.slice(liveFrames.indexOf(create) + 1).filter((f) => itemId(f) === id);
      const dropped = later.find((f) => isClear(f) || (mainframeMeta(f) !== undefined && !mainframeMeta(f)?.streaming));
      expect(dropped, `${id}: a later frame must drop streaming`).toBeDefined();
    }

    const toolCreate = liveFrames.find((f) => itemId(f) === READ_TOOL_ID && mainframeMeta(f)?.created === true);
    expect(toolCreate?.params?.update?.title).toBe('Read');
    const container = mainframeMeta(toolCreate!)?.containerId;
    expect(container, 'the Read call names its container').toBeTruthy();

    // The prompt's own user item leads; the assistant items follow in source order.
    const liveIds = liveItemIds(liveFrames);
    const userCreate = liveFrames.find((f) => f.params?.update?.sessionUpdate === 'user_message');
    expect(liveIds[0]).toBe(itemId(userCreate!));
    const secondSegmentId = `message:1:top:${container}`;
    expect(liveIds.slice(1)).toEqual([`message:0:top:${container}`, READ_TOOL_ID, secondSegmentId]);
    expect(streamingCreates.map(itemId)).toContain(secondSegmentId);
  });

  test('a resume from start replays the same items and closes with replay_complete before its reply', async () => {
    const liveIds = liveItemIds(liveFrames);
    expect(liveIds).toHaveLength(4);
    const ws = await connectAndInitialize();
    const collected = collectUntilQuiet(ws, 1_500, 15_000);
    const replies = collectFrames(ws);
    sendJson(ws, resumeRequest(2, chatId, project.projectPath, START));
    const reply = await replies.next((f) => f['id'] === 2);
    expect(reply['error']).toBeUndefined();
    const frames = await collected;
    await closeSocket(ws);

    expectReplayComplete(frames, chatId, 2);

    // A replay creates every item once, marked, with nothing left streaming on an idle chat.
    const replayed = updates(frames).filter((f) => itemId(f) !== undefined);
    expect(replayed.map(itemId)).toEqual(liveIds);
    for (const frame of replayed) {
      expect(mainframeMeta(frame)?.created, `${itemId(frame)} replays as a create`).toBe(true);
      expect(mainframeMeta(frame)?.streaming, `${itemId(frame)} is not streaming after the turn`).toBeUndefined();
    }
  });
});

test.describe('§facade-streaming-segments (UI)', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'text-tool-text-stream', mockMaxDelayMs: MOCK_MAX_DELAY_MS });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
    cleanupTauriProject(project);
  });

  test('one assistant message renders the text, the Read row, then the final text', async () => {
    const { page } = app;
    const thread = chatThread(page);
    await sendMessage(page, PROMPT);

    await expect(page.getByText(SEGMENT_TWO, { exact: false })).toBeVisible({ timeout: 30_000 });
    await waitForIdle(page);
    await expect(page.getByText(SEGMENT_TWO, { exact: false })).toBeVisible();

    await expect(thread.assistantMessages()).toHaveCount(1);
    const message = thread.assistantMessages();
    const firstText = message.getByText(SEGMENT_ONE, { exact: true });
    await openWork(page);
    const readCard = toolRow(message, 'Read');
    const lastText = message.getByText(SEGMENT_TWO, { exact: true });
    await expect(firstText).toHaveCount(1);
    await expect(readCard).toHaveCount(1);
    await expect(lastText).toHaveCount(1);
    await expect(readCard.getByRole('button', { name: 'Done: Read index.ts' })).toBeVisible();
    await expect(readCard.locator('[data-slot=fade-label]').filter({ hasText: /^index\.ts$/ })).toBeVisible();

    // Source order, by geometry: text above the row, the row above the final text.
    const [firstBox, cardBox, lastBox] = await Promise.all([
      firstText.boundingBox(),
      readCard.boundingBox(),
      lastText.boundingBox(),
    ]);
    expect(firstBox && cardBox && lastBox, 'all three parts must be laid out').toBeTruthy();
    expect(firstBox!.y).toBeLessThan(cardBox!.y);
    expect(cardBox!.y).toBeLessThan(lastBox!.y);
  });
});
