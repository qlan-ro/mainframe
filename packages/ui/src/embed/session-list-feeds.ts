/**
 * Tells the native composer the open chat's session lists: each list its `session/resume` set up on
 * this page's connection, every replacement, and null once the session leaves the connection.
 * Nothing goes out before a chat's first list, so the native side keeps its own lists until then.
 */
import type { SessionConfigOption } from '@qlan-ro/mainframe-types';
import type { SlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';
import type { SessionListStore } from '@qlan-ro/mainframe-client-core/sessions/session-list-store';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

type Controller = Pick<AcpChatController, 'getState'>;
type Client = ReturnType<typeof getAcpFacadeClient>;
type Store<T> = Pick<SessionListStore<T>, 'get' | 'subscribe'>;
type CommandsEvent = { type: 'commands'; chatId: string; commands: SlashCommand[] | null };
type ConfigEvent = {
  type: 'config';
  chatId: string;
  adapterId: string | null;
  configOptions: SessionConfigOption[] | null;
};

export function sessionCommandsFeed(controller: Controller, post: (event: CommandsEvent) => void) {
  return sessionListFeed<SlashCommand>(
    controller,
    (client) => client.commands,
    (chatId, _adapterId, commands) => post({ type: 'commands', chatId, commands }),
  );
}

export function sessionConfigFeed(controller: Controller, post: (event: ConfigEvent) => void) {
  return sessionListFeed<SessionConfigOption>(
    controller,
    (client) => client.config,
    (chatId, adapterId, configOptions) => post({ type: 'config', chatId, adapterId, configOptions }),
  );
}

/** `sync` runs on each state change of the controller; the feed follows its store by itself. */
function sessionListFeed<T>(
  controller: Controller,
  storeOf: (client: Client) => Store<T>,
  post: (chatId: string, adapterId: string | null, list: T[] | null) => void,
) {
  let store: Store<T> | null = null;
  let stopStore = () => {};
  let sent: { chatId: string; list: readonly T[] | undefined } | undefined;
  const sync = () => {
    const { chatId, chatConfig } = controller.getState();
    const adapterId = chatConfig?.adapterId ?? null;
    const next = adapterId ? storeOf(getAcpFacadeClient(adapterId)) : null;
    if (next !== store) {
      stopStore();
      store = next;
      stopStore = store?.subscribe(sync) ?? (() => {});
    }
    const list = store?.get(chatId);
    if (sent?.chatId === chatId ? sent.list === list : list === undefined) return;
    sent = { chatId, list };
    post(chatId, adapterId, list ? [...list] : null);
  };
  return { sync, stop: () => stopStore() };
}
