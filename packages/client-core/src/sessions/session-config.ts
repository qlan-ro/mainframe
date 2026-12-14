/**
 * A session's settings over standard ACP: every list replaces the last, and
 * `session/set_config_option` answers with the refreshed one. The daemon
 * refuses a value its current list does not offer with `-32602` and changes
 * nothing, so callers send only what the session lists.
 */
import {
  SESSION_CONFIG_IDS,
  SET_CONFIG_OPTION_METHOD,
  SessionConfigOptionsSchema,
  SetSessionConfigOptionResponseSchema,
  type Chat,
  type PermissionMode,
  type SessionConfigOption,
  type SessionConfigValue,
  type SessionUpdate,
  type SetSessionConfigOptionRequest,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from '../acp-rpc-connection';
import { offeredValues } from './session-config-view';

type Requester = Pick<RpcConnection, 'sendRequest'>;
export type ConfigValue = SessionConfigValue;
export type ConfigSetter = (configId: string, value: ConfigValue) => Promise<SessionConfigOption[]>;
export type ConfigValues = ReadonlyArray<readonly [string, SessionConfigValue]>;
type ChatSettings = Partial<Pick<Chat, 'model' | 'effort' | 'fast' | 'ultracode' | 'adaptiveThinking' | 'planMode'>> & {
  permissionMode?: PermissionMode;
};
type UpdateSource = (listener: (sessionId: string, update: SessionUpdate) => void) => () => void;

export const SESSION_NOT_FOUND = -32002;

/** The JSON-RPC code of a refusal, whether the runtime kept it as an `RpcError` or as the raw error object. */
export function rpcErrorCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'number' ? code : undefined;
}

/**
 * The settings of each session active on one facade connection. Every setup and
 * `session/set_config_option` reply carries the session's complete list, inside its own frame
 * handler, and each `config_option_update` replaces it. The daemon sends a session's changes only
 * where it is active, so a list is dropped once its session leaves the connection, and all of them
 * go when a new connection is negotiated.
 */
export class SessionConfigStore {
  private readonly lists = new Map<string, readonly SessionConfigOption[]>();
  private readonly listeners = new Set<() => void>();

  constructor(updates: UpdateSource) {
    updates((sessionId, update) => {
      if (update.sessionUpdate === 'config_option_update') this.replace(sessionId, update.configOptions);
    });
  }

  /** `raw` is the session's complete list; an option this client cannot read is left out. */
  replace(sessionId: string, raw: unknown): void {
    const parsed = SessionConfigOptionsSchema.safeParse(raw ?? []);
    this.lists.set(sessionId, parsed.success ? parsed.data : []);
    this.notify();
  }

  /** Undefined until the session is set up on the current connection. */
  get(sessionId: string): readonly SessionConfigOption[] | undefined {
    return this.lists.get(sessionId);
  }

  forget(sessionId: string): void {
    if (this.lists.delete(sessionId)) this.notify();
  }

  clear(): void {
    if (this.lists.size === 0) return;
    this.lists.clear();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export function configRequest(
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
): SetSessionConfigOptionRequest {
  return typeof value === 'boolean'
    ? { sessionId, configId, type: 'boolean', value }
    : { sessionId, configId, type: 'id', value };
}

/** `store` takes the reply's list before any later frame dispatches; a `-32002` drops the session's list there. */
export async function setConfigOption(
  connection: Requester,
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
  store?: SessionConfigStore,
): Promise<SessionConfigOption[]> {
  let options: SessionConfigOption[] | undefined;
  const request = configRequest(sessionId, configId, value);
  try {
    const raw = await connection.sendRequest(SET_CONFIG_OPTION_METHOD, request, (result) => {
      options = SetSessionConfigOptionResponseSchema.parse(result).configOptions;
      store?.replace(sessionId, options);
    });
    return options ?? SetSessionConfigOptionResponseSchema.parse(raw).configOptions;
  } catch (error) {
    if (rpcErrorCode(error) === SESSION_NOT_FOUND) store?.forget(sessionId);
    throw error;
  }
}

/** A setup reply's `configOptions`; absent means the session has none. */
export function readConfigOptions(raw: unknown): SessionConfigOption[] {
  return SessionConfigOptionsSchema.parse(raw ?? []);
}

function offers(option: SessionConfigOption, value: SessionConfigValue): boolean {
  if (option.type === 'boolean') return typeof value === 'boolean';
  return offeredValues(option).some((entry) => entry.value === value);
}

/**
 * Sends each value that differs from the session's list, in order. A setting the session does not
 * have is skipped. A value the list does not offer yet waits for the others, since one change can
 * open another (Ultracode off frees the effort); still unoffered, it goes out and the daemon says why.
 */
export async function applyConfigValues(
  set: ConfigSetter,
  options: SessionConfigOption[],
  values: ConfigValues,
): Promise<SessionConfigOption[]> {
  let list = options;
  let pending = values;
  for (const final of [false, true]) {
    const waiting: Array<readonly [string, SessionConfigValue]> = [];
    for (const [configId, value] of pending) {
      const option = list.find((candidate) => candidate.configId === configId);
      if (option === undefined || option.currentValue === value) continue;
      if (!final && !offers(option, value)) waiting.push([configId, value]);
      else list = await set(configId, value);
    }
    pending = waiting;
  }
  return list;
}

/** The values a draft chose, in the list's order; an unset field keeps the session's own. */
export function draftConfigValues(settings: ChatSettings): ConfigValues {
  const ids = SESSION_CONFIG_IDS;
  const planning = settings.permissionMode === 'plan';
  const values: Array<readonly [string, SessionConfigValue | null | undefined]> = [
    [ids.model, settings.model],
    [ids.effort, settings.effort],
    [ids.fast, settings.fast],
    [ids.ultracode, settings.ultracode],
    [ids.adaptiveThinking, settings.adaptiveThinking],
    [ids.mode, planning ? undefined : settings.permissionMode],
    [ids.plan, settings.planMode ?? (planning || undefined)],
  ];
  return values.filter((entry): entry is readonly [string, SessionConfigValue] => entry[1] != null);
}
