/** A Stop on the plane: written to an active session, and never racing what a dropped connection left. */
import { expect, it } from 'vitest';
import { NotSentError, PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { attachedRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

/** A prompt written under `key-1` whose connection then closed: it waits to be sent again. */
async function droppedPrompt() {
  const rig = await attachedRig();
  const submission = await rig.plane.sendPrompt('hello', {}, 'key-1');
  rig.client.promptCalls[0]!.refuse(new PromptConnectionLost());
  await flushMicrotasks();
  rig.client.nextResumeMeta = { fullReplay: true };
  rig.client.emitReconnect();
  await flushMicrotasks();
  return { rig, submission };
}

it('cancels a session that is not active on this connection only once its catch-up made it active', async () => {
  const rig = await attachedRig();
  rig.client.bumpConnectionGenerationSilently();

  const stop = rig.plane.cancel();
  await flushMicrotasks();
  expect(rig.client.cancelCalls).toEqual([]);
  rig.complete();
  await stop;

  expect(rig.client.cancelCalls).toEqual([CHAT_ID]);
});

it('writes a send made during a Stop after it, though a reconnect superseded the catch-up the Stop waited on', async () => {
  const rig = await attachedRig();
  const cancel = rig.client.cancel.bind(rig.client);
  let promptsBeforeCancel: number | undefined;
  rig.client.cancel = (chatId) => {
    promptsBeforeCancel = rig.client.promptCalls.length;
    cancel(chatId);
  };
  rig.client.bumpConnectionGenerationSilently();

  const stop = rig.plane.cancel();
  await flushMicrotasks();
  rig.client.emitReconnect();
  const send = rig.plane.sendPrompt('after the stop', {}, 'key-2');
  await flushMicrotasks();
  rig.complete();
  await Promise.all([stop, send]);

  expect(promptsBeforeCancel).toBe(0);
  expect(rig.client.promptCalls.map(({ request }) => request.idempotencyKey)).toEqual(['key-2']);
});

it('never sends again, before or after a Stop, what a dropped connection left: it may be in', async () => {
  const { rig, submission } = await droppedPrompt();

  const stop = rig.plane.cancel();
  rig.complete();
  await stop;
  await flushMicrotasks();

  expect(rig.client.cancelCalls).toEqual([CHAT_ID]);
  expect(rig.client.promptCalls).toHaveLength(1);
  await expect(submission.outcome).resolves.toMatchObject({ kind: 'uncertain' });
});

it('sends it again on the next resume when the Stop could not be written', async () => {
  const { rig, submission } = await droppedPrompt();
  rig.client.cancel = () => {
    throw new NotSentError('connection closed');
  };

  const stop = rig.plane.cancel();
  rig.complete();
  await expect(stop).rejects.toThrow('connection closed');
  expect(rig.client.promptCalls).toHaveLength(1);
  rig.client.emitReconnect();
  await flushMicrotasks();
  rig.complete();
  await flushMicrotasks();

  expect(rig.client.promptCalls.map(({ request }) => request.idempotencyKey)).toEqual(['key-1', 'key-1']);
  expect(submission.progress).toBe('waiting');
});
