import { expect, it, vi } from 'vitest';
import { AcpSessionAttachment } from '../acp-session-attachment';
import { CHAT_ID, makeFakeAcpClient } from './acp-test-kit';
import { makeHost, tick } from './acp-attachment-support';

it('starts a new run-state buffer when reconnecting during a staged replay', async () => {
  const client = makeFakeAcpClient({ capabilities: { replayComplete: true } });
  const { host } = makeHost();
  const onResumeStarted = vi.fn();
  const onSubscriptionConfirmed = vi.fn();
  const attachment = new AcpSessionAttachment({ ...host, onResumeStarted, onSubscriptionConfirmed });
  const initial = attachment.attach(client);
  await tick();
  client.emitReplayComplete(CHAT_ID);
  await initial;
  onResumeStarted.mockClear();
  onSubscriptionConfirmed.mockClear();

  const old = attachment.reattach().catch(() => undefined);
  await tick();
  client.emitReconnect();
  await old;
  await tick();
  client.emitReplayComplete(CHAT_ID);
  await tick();

  expect(onResumeStarted).toHaveBeenCalledTimes(2);
  expect(onSubscriptionConfirmed).toHaveBeenCalledOnce();
  attachment.dispose();
});
