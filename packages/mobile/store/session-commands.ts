import { create } from 'zustand';
import type { SlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';

interface SessionCommandsState {
  /** The chat whose session list is held: only the chat the embedded page has open. */
  chatId: string | null;
  commands: readonly SlashCommand[];
}

/** The open chat's slash commands, as its ACP session lists them in the embedded page. */
export const useSessionCommandsStore = create<SessionCommandsState>(() => ({ chatId: null, commands: [] }));

export function setSessionCommands(chatId: string, commands: readonly SlashCommand[]): void {
  useSessionCommandsStore.setState({ chatId, commands });
}
