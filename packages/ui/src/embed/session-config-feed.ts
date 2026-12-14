/**
 * Tells the native composer the open chat's session settings: the list its `session/resume` set up
 * on this page's connection, each replacement, and null once the session leaves the connection.
 * Nothing goes out before a chat's first list, so the native controls keep the chat record until then.
 */
import type { SessionConfigOption } from '@qlan-ro/mainframe-types';
import type { SessionConfigStore } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

type Controller = Pick<AcpChatController, 'getState'>;
type ConfigEvent = {
  type: 'config';
  chatId: string;
  adapterId: string | null;
  configOptions: SessionConfigOption[] | null;
};
type Sent = { chatId: string; options: readonly SessionConfigOption[] | undefined };

/** `sync` runs on each state change of the controller; the feed follows its store by itself. */
export function sessionConfigFeed(controller: Controller, post: (event: ConfigEvent) => void) {
  let store: SessionConfigStore | null = null;
  let stopStore = () => {};
  let sent: Sent | undefined;
  const sync = () => {
    const { chatId, chatConfig } = controller.getState();
    const adapterId = chatConfig?.adapterId ?? null;
    const next = adapterId ? getAcpFacadeClient(adapterId).config : null;
    if (next !== store) {
      stopStore();
      store = next;
      stopStore = store?.subscribe(sync) ?? (() => {});
    }
    const options = store?.get(chatId);
    if (sent?.chatId === chatId ? sent.options === options : options === undefined) return;
    sent = { chatId, options };
    post({ type: 'config', chatId, adapterId, configOptions: options ? [...options] : null });
  };
  return { sync, stop: () => stopStore() };
}
