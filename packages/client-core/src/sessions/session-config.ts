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
  clampEffortToSupported,
  type AdapterModel,
  type Chat,
  type EffortLevel,
  type PermissionMode,
  type SessionConfigOption,
  type SessionConfigValue,
  type SetSessionConfigOptionRequest,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from '../acp-rpc-connection';
import { offeredValues } from './session-config-view';
import { SessionListStore, forgetSessionLists, type SessionLists, type UpdateSource } from './session-list-store';

type Requester = Pick<RpcConnection, 'sendRequest'>;
export type ConfigValue = SessionConfigValue;
export type ConfigSetter = (configId: string, value: ConfigValue) => Promise<SessionConfigOption[]>;
export type ConfigValues = ReadonlyArray<readonly [string, SessionConfigValue]>;
type ChatSettings = Partial<Pick<Chat, 'model' | 'effort' | 'fast' | 'ultracode' | 'adaptiveThinking' | 'planMode'>> & {
  permissionMode?: PermissionMode;
};

export const SESSION_NOT_FOUND = -32002;

/** The JSON-RPC code of a refusal, whether the runtime kept it as an `RpcError` or as the raw error object. */
export function rpcErrorCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'number' ? code : undefined;
}

/** The daemon does not know the session, or it is not active on this connection. */
export function isSessionNotFound(error: unknown): boolean {
  return rpcErrorCode(error) === SESSION_NOT_FOUND;
}

/**
 * The settings of each session active on one facade connection. Every setup and
 * `session/set_config_option` reply carries the session's complete list, inside its own frame
 * handler, and each `config_option_update` replaces it.
 */
export class SessionConfigStore extends SessionListStore<SessionConfigOption> {
  constructor(updates: UpdateSource) {
    super(readListedOptions);
    updates((sessionId, update) => {
      if (update.sessionUpdate === 'config_option_update') this.update(sessionId, update.configOptions);
    });
  }
}

function readListedOptions(raw: unknown): SessionConfigOption[] {
  const parsed = SessionConfigOptionsSchema.safeParse(raw ?? []);
  return parsed.success ? parsed.data : [];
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

/**
 * `lists` take the reply's settings before any later frame dispatches. A `-32002` means the session is
 * not active here, so its lists go.
 */
export async function setConfigOption(
  connection: Requester,
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
  lists?: SessionLists,
): Promise<SessionConfigOption[]> {
  let options: SessionConfigOption[] | undefined;
  const request = configRequest(sessionId, configId, value);
  try {
    const raw = await connection.sendRequest(SET_CONFIG_OPTION_METHOD, request, (result) => {
      options = SetSessionConfigOptionResponseSchema.parse(result).configOptions;
      lists?.config?.update(sessionId, options);
    });
    return options ?? SetSessionConfigOptionResponseSchema.parse(raw).configOptions;
  } catch (error) {
    if (isSessionNotFound(error)) forgetSessionLists(lists, sessionId);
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

type ModelEfforts = Pick<AdapterModel, 'supportedEfforts' | 'defaultEffort'>;

function effortOn(model: ModelEfforts | null | undefined, effort: EffortLevel | null | undefined) {
  if (!effort || !model?.supportedEfforts?.length) return effort;
  return clampEffortToSupported(effort, model.supportedEfforts, model.defaultEffort);
}

/**
 * The values a draft chose, in the list's order; an unset field keeps the session's own. An effort
 * `model` lacks goes out as the level the picker shows for it, since the daemon refuses the other.
 */
export function draftConfigValues(settings: ChatSettings, model?: ModelEfforts | null): ConfigValues {
  const ids = SESSION_CONFIG_IDS;
  const planning = settings.permissionMode === 'plan';
  const values: Array<readonly [string, SessionConfigValue | null | undefined]> = [
    [ids.model, settings.model],
    [ids.effort, effortOn(model, settings.effort)],
    [ids.fast, settings.fast],
    [ids.ultracode, settings.ultracode],
    [ids.adaptiveThinking, settings.adaptiveThinking],
    [ids.mode, planning ? undefined : settings.permissionMode],
    [ids.plan, settings.planMode ?? (planning || undefined)],
  ];
  return values.filter((entry): entry is readonly [string, SessionConfigValue] => entry[1] != null);
}
