/**
 * A session's ACP settings list read into the fields first-party clients show. The list says what
 * the next turn runs with and what each control offers; the chat record and the provider catalog
 * fill in what ACP does not carry, such as the requested plan mode once the CLI reports a mode.
 */
import {
  EXECUTION_MODES,
  FEATURE_CONFIG_IDS,
  MAINFRAME_META_NAMESPACE,
  SESSION_CONFIG_IDS,
  type AdapterModel,
  type Chat,
  type EffortLevel,
  type ExecutionMode,
  type FeatureKey,
  type SessionConfigOption,
} from '@qlan-ro/mainframe-types';

export interface OfferedValue {
  value: string;
  name: string;
  description?: string;
}

export interface SessionConfigView {
  model?: { current: string; offered: OfferedValue[] };
  /** Absent when the running model has no effort control; null while the provider default applies. */
  effort?: EffortLevel | null;
  efforts: EffortLevel[];
  /** Only the features the running model supports. */
  features: Partial<Record<FeatureKey, boolean>>;
  mode?: { current: ExecutionMode; requested: ExecutionMode; offered: ExecutionMode[] };
  plan?: boolean;
}

type Select = Extract<SessionConfigOption, { type: 'select' }>;
type SelectEntry = Select['options'][number];
type SelectGroup = Extract<SelectEntry, { groupId: string }>;
type ModelCaps = Pick<AdapterModel, 'supportsFast' | 'supportsUltracode' | 'supportsAdaptiveThinking'> & {
  supportedEfforts?: EffortLevel[];
};

const PROVIDER_DEFAULT = 'default';
const EFFORTS: Record<EffortLevel, true> = {
  none: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true,
  ultra: true,
};
const isEffort = (value: unknown): value is EffortLevel =>
  typeof value === 'string' && EFFORTS[value as EffortLevel] === true;
const isMode = (value: unknown): value is ExecutionMode => EXECUTION_MODES.some((mode) => mode === value);
const inherits = (model: string | undefined) => !model || model === PROVIDER_DEFAULT;
const isGroup = (entry: SelectEntry): entry is SelectGroup => typeof entry.groupId === 'string';

/** Every value a select offers, its groups flattened. */
export function offeredValues(option: Select): OfferedValue[] {
  const entries: SelectEntry[] = option.options;
  return entries
    .flatMap((entry) => (isGroup(entry) ? entry.options : [entry]))
    .map(({ value, name, description }) => ({ value, name, ...(description == null ? {} : { description }) }));
}

function select(options: readonly SessionConfigOption[], configId: string): Select | undefined {
  const option = options.find((candidate) => candidate.configId === configId);
  return option?.type === 'select' ? option : undefined;
}

function flag(options: readonly SessionConfigOption[], configId: string): boolean | undefined {
  const option = options.find((candidate) => candidate.configId === configId);
  return option?.type === 'boolean' ? option.currentValue : undefined;
}

function readMode(option: Select | undefined): SessionConfigView['mode'] {
  if (!option || !isMode(option.currentValue)) return undefined;
  const requested = (option._meta?.[MAINFRAME_META_NAMESPACE] as { requested?: unknown } | undefined)?.requested;
  const offered = offeredValues(option)
    .map((entry) => entry.value)
    .filter(isMode);
  return { current: option.currentValue, requested: isMode(requested) ? requested : option.currentValue, offered };
}

export function readSessionConfig(options: readonly SessionConfigOption[]): SessionConfigView {
  const model = select(options, SESSION_CONFIG_IDS.model);
  const effort = select(options, SESSION_CONFIG_IDS.effort);
  const features: SessionConfigView['features'] = {};
  for (const [key, configId] of Object.entries(FEATURE_CONFIG_IDS) as Array<[FeatureKey, string]>) {
    const on = flag(options, configId);
    if (on !== undefined) features[key] = on;
  }
  return {
    model: model && { current: model.currentValue, offered: offeredValues(model) },
    effort: effort && (isEffort(effort.currentValue) ? effort.currentValue : null),
    efforts: effort ? offeredValues(effort).flatMap(({ value }) => (isEffort(value) ? [value] : [])) : [],
    features,
    mode: readMode(select(options, SESSION_CONFIG_IDS.mode)),
    plan: flag(options, SESSION_CONFIG_IDS.plan),
  };
}

/**
 * The chat record with what the session's list says. A model left to the provider keeps the
 * record's own spelling. ACP cannot tell a reported mode from a requested one when they match, so
 * the record says whether the CLI reported one, and keeps the requested plan mode once it has.
 */
export function withSessionConfig(chat: Chat, view: SessionConfigView): Chat {
  const live: Chat = { ...chat, sessionEffort: view.effort ?? null };
  if (view.model && !(inherits(view.model.current) && inherits(chat.model))) live.model = view.model.current;
  for (const [key, on] of Object.entries(view.features) as Array<[FeatureKey, boolean]>) live[key] = on;
  const reported = chat.effectivePermissionMode !== undefined;
  if (view.mode) {
    live.permissionMode = view.mode.requested;
    const differs = view.mode.current !== view.mode.requested;
    live.effectivePermissionMode = reported || differs ? (view.plan ? 'plan' : view.mode.current) : undefined;
  }
  if (view.plan !== undefined && !reported) live.planMode = view.plan;
  return live;
}

/** The provider's catalog cut to the models the session offers, with the modes it offers. */
export function withSessionModels<
  A extends {
    models?: AdapterModel[];
    capabilities?: { planMode: boolean; autoMode?: boolean; noUnattended?: boolean };
  },
>(adapter: A, view: SessionConfigView): A {
  const models = adapter.models ?? [];
  const offered = view.model?.offered;
  const listed = offered ? models.filter((model) => offered.some((entry) => entry.value === model.id)) : models;
  const added: AdapterModel[] = (offered ?? [])
    .filter((entry) => entry.value !== PROVIDER_DEFAULT && !models.some((model) => model.id === entry.value))
    .map((entry) => ({ id: entry.value, label: entry.name, description: entry.description }));
  const capabilities = adapter.capabilities && {
    ...adapter.capabilities,
    planMode: view.plan !== undefined,
    noUnattended: view.mode ? !view.mode.offered.includes('yolo') : adapter.capabilities.noUnattended,
    autoMode: view.mode ? view.mode.offered.includes('auto') : adapter.capabilities.autoMode,
  };
  return { ...adapter, models: [...listed, ...added], capabilities };
}

/**
 * The running model's controls as the session offers them. While Ultracode holds the effort, the
 * catalog's levels stay so the effort control can show them locked.
 */
export function withSessionCaps<M extends ModelCaps>(model: M, view: SessionConfigView): M {
  const efforts = view.features.ultracode ? (model.supportedEfforts ?? []) : view.efforts;
  return {
    ...model,
    supportedEfforts: view.effort === undefined ? [] : efforts,
    supportsFast: view.features.fast !== undefined,
    supportsUltracode: view.features.ultracode !== undefined,
    supportsAdaptiveThinking: view.features.adaptiveThinking !== undefined,
  };
}
