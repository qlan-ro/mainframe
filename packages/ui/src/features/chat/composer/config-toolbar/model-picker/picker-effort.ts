/**
 * What the picker says about effort: the level a row's pick gives, whether the chat chose it,
 * and who set it when it did not. Mirrors `displayEffort`, the daemon resolver's clamp.
 */
import type { AdapterModel, Chat, EffortLevel, ProviderConfig } from '@qlan-ro/mainframe-types';
import { displayEffort, effortOptions, EFFORT_META, type TuningDefaults } from '@/lib/model-tuning';
import { cliConfiguresTuning } from '../use-provider-defaults';

export interface RowEffort {
  level: EffortLevel | null;
  /** Ultracode holds it at Extra-high. */
  locked: boolean;
  /** Nobody chose it for this chat. */
  inherited: boolean;
}

/** The slider's names: the control's own, with Max short enough to sit at the track's end. */
export const effortName = (level: EffortLevel) => (level === 'max' ? 'Max' : EFFORT_META[level].label);

export const effortLevels = (model: AdapterModel): EffortLevel[] => effortOptions(model).map((option) => option.id);

/** The effort the selected model runs at; a live session's own level comes first. */
export function currentEffort(chat: Chat, model: AdapterModel, defaults?: TuningDefaults): RowEffort {
  const { value, locked } = displayEffort(chat, model, defaults);
  return { level: value, locked, inherited: chat.effort == null };
}

/** What picking `model` by its name gives: the chat's effort, clamped to the model; else the inherited one. */
export function rowEffort(chat: Chat, model: AdapterModel, defaults?: TuningDefaults): RowEffort {
  return currentEffort({ ...chat, sessionEffort: undefined }, model, defaults);
}

/** Nobody here knows it: the provider settles it when it starts. */
export const UNKNOWN_EFFORT: RowEffort = { level: null, locked: false, inherited: true };

/** The effort a draft moved to `adapterId` starts on: Settings', else the CLI's own or the model's default. */
export function startingEffort(adapterId: string, model: AdapterModel, config?: ProviderConfig): RowEffort {
  const fromCli = cliConfiguresTuning(adapterId) && !config?.defaultEffort;
  const { value, locked } = displayEffort({}, model, {
    ...config,
    ...(fromCli ? { configuredEffort: 'unknown' } : {}),
  });
  return { level: value, locked, inherited: true };
}

/** The level "Use default" goes back to. */
export function defaultEffort(chat: Chat, model: AdapterModel, defaults?: TuningDefaults): EffortLevel | null {
  return displayEffort({ ...chat, effort: null, sessionEffort: undefined }, model, defaults).value;
}

/** Who set an effort the chat did not choose, for the caption beside the slider. */
export function effortOrigin(chat: Chat, defaults: TuningDefaults | undefined, provider: string): string {
  if (chat.sessionEffort != null) return 'Held by this session';
  if (defaults?.defaultEffort) return 'From Settings';
  if (defaults?.configuredEffort === 'unknown') return `${provider} decides when it starts`;
  if (defaults?.configuredEffort) return `From your ${provider} config`;
  return 'Model default';
}
