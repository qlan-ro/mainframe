import { create } from 'zustand';
import type { SlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';

interface SessionCommandsState {
  /** The chat whose session list is held: only the chat the embedded page has open. */
  chatId: string | null;
  /** Null until the page's session lists its commands, and again once it leaves the page's connection. */
  commands: readonly SlashCommand[] | null;
}

const NONE: SessionCommandsState = { chatId: null, commands: null };

/** The open chat's slash commands, as its ACP session lists them in the embedded page. */
export const useSessionCommandsStore = create<SessionCommandsState>(() => NONE);

export function setSessionCommands(chatId: string, commands: readonly SlashCommand[] | null): void {
  useSessionCommandsStore.setState({ chatId, commands });
}

export function clearSessionCommands(): void {
  useSessionCommandsStore.setState(NONE);
}
