/**
 * §facade-queued-prompt — PR #688 review-fix verification scenario 3
 * ("a prompt queued behind a running turn appears last and stays last after the
 * dequeue", plan `docs/plans/2026-09-14-pr-688-review-fixes-plan.md` Verification
 * step 7).
 *
 * Spec decision D1: a queued turn leaves the transcript entirely. The encoder drops
 * any message carrying `queued` metadata (`encoder.rs::is_queued`), so a queued
 * prompt renders from the `_mainframe.dev/queue_state` snapshot alone and its
 * dequeue is a plain create at the tail — never a reorder, which the wire cannot
 * express. The regression this guards is the queued user message being encoded at
 * send time, which puts it ABOVE the output of the turn it is waiting on. The
 * held prompt's `session/prompt` reply waits for that dequeue and names the
 * `user_message` it became. Queue snapshots are opt-in (`queuedPrompts`).
 *
 * The `queued-prompt` recording holds turn 1 open for 3s on its `onResult` (the
 * mock's release signal); `mockMaxDelayMs` widens the 120ms replay clamp so that
 * window is real. The mock synthesizes the dequeue ack from the daemon's live uuid,
 * so the fixture carries no `onQueuedProcessed` line.
 */
import { test, expect } from '@playwright/test';
import { startDaemon, stopDaemon, type DaemonHandle } from '../fixtures/daemon.js';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createHeadlessProject, cleanupHeadlessProject, type HeadlessProject } from '../helpers/tauri/headless-chat.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { chatThread } from '../helpers/tauri/page-objects.js';
import { sendJson, replyTo, collectFrames, type FrameCollector, closeSocket } from '../helpers/tauri/raw-ws-client.js';
import {
  START,
  promptRequest,
  resumeRequest,
  insertedMessageId,
  connectAndInitialize,
  openSession,
  expectReplayComplete,
  queueStateAfterReply,
} from '../helpers/tauri/facade-protocol-support.js';

/** Turn 1 parks 3s on its `onResult`; the clamp must not collapse that window. */
const MOCK_MAX_DELAY_MS = 3_000;
const RUNNING_PROMPT = 'Take your time on the first turn';
const QUEUED_PROMPT = 'And now the prompt that waited';
const RUNNING_ANSWER = 'TURN-ONE-ANSWER: the running turn finished.';
const QUEUED_ANSWER = 'TURN-TWO-ANSWER: the queued prompt ran second.';

interface Frame {
  id?: unknown;
  method?: string;
  params?: {
    refs?: { content?: string }[];
    update?: { sessionUpdate?: string; messageId?: string; content?: unknown };
  };
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (block as { text?: string }).text ?? '')
    .join('')
    .trim();
}

function queueSnapshots(frames: Frame[]): Frame[] {
  return frames.filter((frame) => frame.method === '_mainframe.dev/queue_state');
}

function refContents(frame: Frame | undefined): string[] {
  return (frame?.params?.refs ?? []).map((ref) => ref.content ?? '');
}

function indexOfReply(frames: Frame[], id: number): number {
  return frames.findIndex((frame) => frame.id === id && frame.method === undefined);
}

/** Index of the first `session/update` creating a message item with exactly `text`. */
function indexOfCreate(frames: Frame[], sessionUpdate: string, text: string): number {
  return frames.findIndex(
    (frame) =>
      frame.method === 'session/update' &&
      frame.params?.update?.sessionUpdate === sessionUpdate &&
      textOf(frame.params.update.content) === text,
  );
}

async function readThrough(reader: FrameCollector, frames: Frame[], done: () => boolean): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!done()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Timed out waiting for queued prompt frames');
    frames.push(await reader.next(() => true, remaining));
  }
}

test.describe('§facade-queued-prompt (wire)', () => {
  let handle: DaemonHandle;
  let project: HeadlessProject;

  test.beforeAll(async () => {
    handle = await startDaemon({ recordingKey: 'queued-prompt', mockMaxDelayMs: MOCK_MAX_DELAY_MS });
    project = await createHeadlessProject();
  });

  test.afterAll(async () => {
    await stopDaemon(handle);
    cleanupHeadlessProject(project);
  });

  test('the queued prompt is announced in queue_state while it waits, and created only after the running turn’s last item', async () => {
    test.setTimeout(90_000);
    const { ws, sessionId: chatId } = await openSession(project.projectPath, { queuedPrompts: true });
    const frames: Frame[] = [];
    const watch = collectFrames(ws);
    const running = replyTo(ws, 3);
    sendJson(ws, promptRequest(3, chatId, RUNNING_PROMPT));
    await running;
    sendJson(ws, promptRequest(4, chatId, QUEUED_PROMPT));

    // A client reconnecting while the prompt waits (turn 1 parks for 3s) gets
    // the queued prompt in the snapshot that follows its replay's reply.
    await readThrough(watch, frames, () => queueSnapshots(frames).some((f) => refContents(f).includes(QUEUED_PROMPT)));
    const reconnecting = await connectAndInitialize({ queuedPrompts: true });
    const resumeFrames: Frame[] = [];
    const resumed = collectFrames(reconnecting);
    sendJson(reconnecting, resumeRequest(2, chatId, project.projectPath, START));
    await readThrough(resumed, resumeFrames, () => queueStateAfterReply(resumeFrames, chatId, 2) !== undefined);
    await closeSocket(reconnecting);
    expectReplayComplete(resumeFrames, chatId, 2);
    expect(refContents(queueStateAfterReply(resumeFrames, chatId, 2) as Frame)).toEqual([QUEUED_PROMPT]);

    await readThrough(
      watch,
      frames,
      () =>
        indexOfReply(frames, 4) !== -1 &&
        indexOfCreate(frames, 'agent_message', QUEUED_ANSWER) !== -1 &&
        refContents(queueSnapshots(frames).at(-1)).length === 0,
    );
    await closeSocket(ws);

    // While turn 1 runs, the second prompt lives in the queue snapshot — with its
    // real content, which is what the client renders it from (D1).
    const queuedSnapshotIndex = frames.findIndex(
      (frame) => frame.method === '_mainframe.dev/queue_state' && refContents(frame).includes(QUEUED_PROMPT),
    );
    expect(queuedSnapshotIndex, 'queue_state must announce the mid-turn prompt').toBeGreaterThanOrEqual(0);
    expect(refContents(frames[queuedSnapshotIndex])).toEqual([QUEUED_PROMPT]);

    // …and NOT in the transcript. Its user item is created only on the dequeue,
    // after the running turn's own last item — a create above that answer is the
    // reorder the wire cannot express.
    const queuedCreate = indexOfCreate(frames, 'user_message', QUEUED_PROMPT);
    const runningAnswer = indexOfCreate(frames, 'agent_message', RUNNING_ANSWER);
    expect(runningAnswer, 'the running turn must produce its answer item').toBeGreaterThanOrEqual(0);
    expect(queuedCreate, 'the queued prompt must reach the transcript').toBeGreaterThanOrEqual(0);
    expect(queuedCreate).toBeGreaterThan(runningAnswer);
    expect(queuedCreate).toBeGreaterThan(queuedSnapshotIndex);

    // The held prompt's reply waits for that insertion and names its item.
    const heldReply = indexOfReply(frames, 4);
    expect(heldReply, 'the held prompt must be answered once inserted').toBeGreaterThan(runningAnswer);
    const reply = frames[heldReply] as Record<string, unknown>;
    expect(insertedMessageId(reply)).toBe(frames[queuedCreate]!.params?.update?.messageId);

    // The dequeue closes the queue: the last snapshot is empty.
    const snapshots = queueSnapshots(frames);
    expect(refContents(snapshots[snapshots.length - 1])).toEqual([]);
  });
});

test.describe('§facade-queued-prompt (UI)', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'queued-prompt', mockMaxDelayMs: MOCK_MAX_DELAY_MS });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
    cleanupTauriProject(project);
  });

  test('the queued prompt is the last user message and sits below the running turn output after its dequeue', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    const thread = chatThread(page);

    await sendMessage(page, RUNNING_PROMPT);
    await sendMessage(page, QUEUED_PROMPT);

    await expect(page.getByText(QUEUED_ANSWER, { exact: false })).toBeVisible({ timeout: 30_000 });
    await waitForIdle(page);

    await expect(thread.userMessages()).toHaveCount(2);
    await expect(thread.userMessages().last()).toContainText(QUEUED_PROMPT);

    // Geometry, not just ordering in the DOM query: the dequeued prompt renders
    // BELOW the answer of the turn it waited on.
    const runningAnswerBox = await thread.assistantMessages().filter({ hasText: RUNNING_ANSWER }).boundingBox();
    const queuedPromptBox = await thread.userMessages().filter({ hasText: QUEUED_PROMPT }).boundingBox();
    expect(runningAnswerBox, 'the running turn answer must be mounted').not.toBeNull();
    expect(queuedPromptBox, 'the dequeued prompt must be mounted').not.toBeNull();
    expect(queuedPromptBox!.y).toBeGreaterThan(runningAnswerBox!.y);
  });
});
