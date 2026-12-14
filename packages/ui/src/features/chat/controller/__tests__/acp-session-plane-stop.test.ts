/** A Stop on the plane: written to an active session, before the sends made while it is on its way. */
import { expect, it } from 'vitest';
import { StoppedBeforeWrite } from '../send-attempt';
import { attachedRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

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

it('writes no send a Stop overtook while it waited for the catch-up', async () => {
  const rig = await attachedRig();
  rig.client.bumpConnectionGenerationSilently();
  let live = true;

  const send = rig.plane.sendPrompt('before the stop', {}, 'key-1', () => live);
  await flushMicrotasks();
  live = false;
  rig.complete();

  await expect(send).rejects.toBeInstanceOf(StoppedBeforeWrite);
  expect(rig.client.promptCalls).toEqual([]);
});
