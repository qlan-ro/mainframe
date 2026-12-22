import { create } from 'zustand';
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';

interface SessionConfigState {
  /** The chat whose list is held: only the chat the embedded page has open. */
  chatId: string | null;
  /** The provider whose connection listed it. */
  adapterId: string | null;
  /** Null until the page's session lists its settings, and again once it leaves the page's connection. */
  options: readonly SessionConfigOption[] | null;
  /** Values this device sent that no list has answered yet, by option id. */
  pending: Readonly<Record<string, SessionConfigValue>>;
}

const NONE: SessionConfigState = { chatId: null, adapterId: null, options: null, pending: {} };

/** The open chat's settings, as its ACP session lists them in the embedded page. */
export const useSessionConfigStore = create<SessionConfigState>(() => NONE);

export function setSessionConfig(
  chatId: string,
  adapterId: string | null,
  options: readonly SessionConfigOption[] | null,
): void {
  useSessionConfigStore.setState({ chatId, adapterId, options, pending: {} });
}

export function clearSessionConfig(): void {
  useSessionConfigStore.setState(NONE);
}

/** Shows `value` over the chat's list until the next list arrives. */
export function holdConfigValue(chatId: string, configId: string, value: SessionConfigValue): void {
  const { chatId: held, pending } = useSessionConfigStore.getState();
  if (held === chatId) useSessionConfigStore.setState({ pending: { ...pending, [configId]: value } });
}

/** Drops a refused value, unless a later choice replaced it. */
export function releaseConfigValue(chatId: string, configId: string, value: SessionConfigValue): void {
  const { chatId: held, pending } = useSessionConfigStore.getState();
  if (held !== chatId || pending[configId] !== value) return;
  const rest = { ...pending };
  delete rest[configId];
  useSessionConfigStore.setState({ pending: rest });
}
