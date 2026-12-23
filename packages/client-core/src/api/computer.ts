import type { ComputerApp, ComputerState } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

/** Where Computer Use stands on a worker, whatever its chats do with it. */
export interface ComputerHost {
  /** Whether the worker can have it: a person's own Mac. */
  supported: boolean;
  /** Never a state of one chat's own app or question. */
  state: ComputerState;
  /** What the person chose "Always allow this app" for. The helper keeps it, so it is absent while that is away. */
  alwaysAllowed?: ComputerApp[];
}

/** Nothing here asks for an app or allows one: only the helper's own panel does. */
export function createComputerApi(http: Http) {
  const base = () => `${http.apiBase()}/api/computer`;
  const chat = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/computer`;
  return {
    host: () => http.request<ComputerHost>('GET', base()),
    removeAlwaysAllowed: (bundleId: string) =>
      http.requestEmpty('DELETE', `${base()}/always-allowed/${encodeURIComponent(bundleId)}`),
    state: (chatId: string) => http.request<ComputerState>('GET', chat(chatId)),
    stop: (chatId: string) => http.requestEmpty('POST', `${chat(chatId)}/stop`),
  };
}

export type ComputerApi = ReturnType<typeof createComputerApi>;
