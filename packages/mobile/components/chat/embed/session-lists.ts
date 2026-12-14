import type { BridgeEvent } from '../../../lib/transcript-bridge';
import { setSessionCommands } from '../../../store/session-commands';
import { clearSessionConfig, setSessionConfig } from '../../../store/session-config';

/** The open chat's session lists from the page. A page that starts again has none until its session lists them. */
export function receiveSessionLists(event: BridgeEvent, chatId: string | undefined): void {
  if (event.type === 'ready') clearSessionConfig();
  if (event.type === 'commands' && event.chatId === chatId) setSessionCommands(event.chatId, event.commands);
  if (event.type === 'config' && event.chatId === chatId) {
    setSessionConfig(event.chatId, event.adapterId, event.configOptions);
  }
}
