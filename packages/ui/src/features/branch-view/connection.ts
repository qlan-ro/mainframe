import { viewGrant } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import type { CloudShareDetail } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../cloud/account';
import { KeyChanged, localRelay, relayDevice } from '../cloud/relay-device';
import { decoder, type Frame } from './frames';

export function follow(
  account: Account,
  share: CloudShareDetail,
  receive: (frame: Frame) => void,
  failed: (error?: unknown) => void,
) {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, account.signal]);
  let timer: ReturnType<typeof setTimeout>;
  const reset = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), ms);
  };
  let detached = false;
  async function connect() {
    reset(22000);
    const { publicKey } = await relayDevice.identity();
    signal.throwIfAborted();
    const grant = await viewGrant(account.transport, share, publicKey);
    signal.throwIfAborted();
    const response = await localRelay('view', grant, signal);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Connection closed.');
    // Pairing used part of the first wait. From here every line, even an empty one, is progress.
    reset(22000);
    const read = decoder(receive);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      signal.throwIfAborted();
      reset(6500);
      read(value);
    }
  }
  function finish(error?: unknown) {
    clearTimeout(timer);
    controller.abort();
    if (!detached) failed(error instanceof KeyChanged ? error : undefined);
  }
  void connect().then(() => finish(), finish);
  return () => {
    detached = true;
    finish();
  };
}
