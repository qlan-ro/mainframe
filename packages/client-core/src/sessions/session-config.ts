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
  type SetSessionConfigOptionRequest,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from '../acp-rpc-connection';

type Requester = Pick<RpcConnection, 'sendRequest'>;
export type ConfigValue = SessionConfigValue;
export type ConfigSetter = (configId: string, value: ConfigValue) => Promise<SessionConfigOption[]>;
export type ConfigValues = ReadonlyArray<readonly [string, SessionConfigValue]>;
type ChatSettings = Partial<Pick<Chat, 'model' | 'effort' | 'fast' | 'ultracode' | 'adaptiveThinking' | 'planMode'>> & {
  permissionMode?: PermissionMode;
};

export function configRequest(
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
): SetSessionConfigOptionRequest {
  return typeof value === 'boolean'
    ? { sessionId, configId, type: 'boolean', value }
    : { sessionId, configId, type: 'id', value };
}

export async function setConfigOption(
  connection: Requester,
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
): Promise<SessionConfigOption[]> {
  const result = await connection.sendRequest(SET_CONFIG_OPTION_METHOD, configRequest(sessionId, configId, value));
  return SetSessionConfigOptionResponseSchema.parse(result).configOptions;
}

/** A setup reply's `configOptions`; absent means the session has none. */
export function readConfigOptions(raw: unknown): SessionConfigOption[] {
  return SessionConfigOptionsSchema.parse(raw ?? []);
}

type SelectEntry = Extract<SessionConfigOption, { type: 'select' }>['options'][number];
type SelectGroup = Extract<SelectEntry, { groupId: string }>;
const isGroup = (entry: SelectEntry): entry is SelectGroup => typeof entry.groupId === 'string';

function offers(option: SessionConfigOption, value: SessionConfigValue): boolean {
  if (option.type === 'boolean') return typeof value === 'boolean';
  const entries: SelectEntry[] = option.options;
  return entries.some((entry) =>
    isGroup(entry) ? entry.options.some((inner) => inner.value === value) : entry.value === value,
  );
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
