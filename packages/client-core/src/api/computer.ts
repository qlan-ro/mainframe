import type { AlwaysAllowedApp, ComputerState } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

/** Where Computer Use stands on a worker, whatever its chats do with it. */
export interface ComputerHost {
  /** Whether the worker can have it: a person's own Mac. */
  supported: boolean;
  /** Never a state of one chat's own app or question. */
  state: ComputerState;
}

/** Nothing here asks for an app or allows one: only the helper's own panel does. */
export function createComputerApi(http: Http) {
  const base = () => `${http.apiBase()}/api/computer`;
  const chat = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/computer`;
  return {
    host: () => http.request<ComputerHost>('GET', base()),
    /** The helper keeps the list, so this fails while it isn't connected. */
    alwaysAllowed: () => http.request<AlwaysAllowedApp[]>('GET', `${base()}/always-allowed`),
    removeAlwaysAllowed: (entryId: string) =>
      http.request<AlwaysAllowedApp[]>('DELETE', `${base()}/always-allowed/${encodeURIComponent(entryId)}`),
    state: (chatId: string) => http.request<ComputerState>('GET', chat(chatId)),
    stop: (chatId: string) => http.requestEmpty('POST', `${chat(chatId)}/stop`),
  };
}

export type ComputerApi = ReturnType<typeof createComputerApi>;
