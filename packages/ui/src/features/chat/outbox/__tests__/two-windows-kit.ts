/** Windows of one app: each has its own copy of every module; the storage and the browser's locks are shared. */
import type { Attachment, CreateAttachment } from '@assistant-ui/react';
import { vi } from 'vitest';
import type { QueueTakeBack } from '@/lib/api/chats';
import type { BoxHost } from '../bring-back';

export const CHAT = 'chat-1';
type Hold = (lock: object | null) => unknown;

const held = new Set<string>();
const locks = {
  async request(name: string, options: Hold | { ifAvailable?: boolean }, hold?: Hold) {
    const act = hold ?? (options as Hold);
    if (held.has(name)) return act(null);
    held.add(name);
    try {
      return await act({ name });
    } finally {
      held.delete(name);
    }
  },
};

export function useSharedLocks(): void {
  held.clear();
  vi.stubGlobal('navigator', { userAgent: navigator.userAgent, platform: navigator.platform, locks });
}

function messageBox() {
  let text = '';
  const attachments: Attachment[] = [];
  return {
    getState: () => ({ text, attachments }),
    setText: (next: string) => void (text = next),
    addAttachment: async (file: File | CreateAttachment) => void attachments.push(file as unknown as Attachment),
  };
}

/** Starts a window. What another one writes reaches it only when it looks: no storage event is delivered. */
export async function openWindow() {
  return (await loadWindow())();
}

export async function loadWindow() {
  vi.resetModules();
  const { makeHost, ref } = await import('../../controller/__tests__/chat-action-kit');
  const { sendChatMessage, retryChatMessage, sendHeldMessages } = await import('../../controller/chat-actions');
  const { makeMsg } = await import('../../controller/__tests__/acp-test-kit');
  const { askBack } = await import('../../controller/remove-queued');
  const { collect, editRecord, takeBack } = await import('../bring-back');
  const outbox = await import('../outbox');
  const { thisWindow } = await import('../windows');
  const { keyedMessageId } = await import('../../controller/keyed-message-id');
  const { submitBox } = await import('../keep-box');
  const { saw, startReconciling } = await import('../reconcile');
  const { holdMove, moveOutboxRecords } = await import('../move-records');
  return async () => {
    held.add('mf:window:' + thisWindow());
    outbox.useOutbox.setState({ records: [] });
    await outbox.openOutbox();
    const rig = makeHost({ chat: { id: CHAT, temporary: false } });
    const box = messageBox();
    const takeQueued = vi.fn<(id: string) => Promise<QueueTakeBack>>(async () => ({ outcome: 'cancelled' }));
    const host: BoxHost = {
      ...{ port: 1, threadId: CHAT, composer: box, current: () => true, takeQueued },
      askBack: (ref) => askBack(rig.host, ref),
    };
    return {
      ...{ outbox, rig, takeQueued, keyedMessageId, ref, makeMsg, submitBox, saw, startReconciling },
      ...{ holdMove, moveOutboxRecords, sendHeldMessages },
      pencil: (ref: Parameters<typeof takeBack>[1]) => takeBack(host, ref),
      record: () => outbox.recordsOf(CHAT)[0],
      clear: () => box.setText(''),
      box: () => ({ text: box.getState().text, files: box.getState().attachments.map(({ name }) => name) }),
      send: (message = makeMsg('ship it')) => sendChatMessage(rig.host, message),
      /** "Send now" on its row. */
      retry: (id: string) => retryChatMessage(rig.host, id),
      /** "Remove" on its row. */
      remove: (id: string) => outbox.drop(id, outbox.REMOVABLE),
      edit: (id: string) => editRecord(host, id, 'above'),
      /** Its message box is on screen. */
      collect: () => collect(host, outbox.recordsOf(CHAT)),
      /** It crashes: the browser frees what it had locked. */
      die: () => {
        held.delete(`mf:window:${thisWindow()}`);
      },
    };
  };
}
