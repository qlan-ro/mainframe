/**
 * Tells the native composer the attached session's slash commands: the list its `session/resume`
 * set up on this page's connection, then each replacement. Nothing goes out before the session is
 * set up, so the native picker keeps its own lists until then.
 */
import type { SessionCommandStore, SlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

type Controller = Pick<AcpChatController, 'getState'>;
type CommandsEvent = { type: 'commands'; chatId: string; commands: SlashCommand[] };

/** `sync` runs on each state change of the controller; the feed follows its store by itself. */
export function sessionCommandsFeed(controller: Controller, post: (event: CommandsEvent) => void) {
  let store: SessionCommandStore | null = null;
  let stopStore = () => {};
  let sent: readonly SlashCommand[] | undefined;
  const sync = () => {
    const { chatId, chatConfig } = controller.getState();
    const next = chatConfig?.adapterId ? getAcpFacadeClient(chatConfig.adapterId).commands : null;
    if (next !== store) {
      stopStore();
      store = next;
      stopStore = store?.subscribe(sync) ?? (() => {});
    }
    const commands = store?.get(chatId);
    if (!commands || commands === sent) return;
    sent = commands;
    post({ type: 'commands', chatId, commands: [...commands] });
  };
  return { sync, stop: () => stopStore() };
}
