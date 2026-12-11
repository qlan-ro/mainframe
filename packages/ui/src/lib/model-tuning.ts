/**
 * Pure model-tuning selectors for the composer config toolbar.
 *
 * Every visible control is a pure function of the SELECTED model's advertised
 * capabilities (`supportedEfforts`, `supports*`) — nothing hardcoded per
 * provider. Mirrors the daemon resolver's clamp + ultracode→xhigh coercion so
 * the chip can never disagree with what actually spawns.
 *
 * Ported verbatim from `packages/app-electron/.../lib/model-tuning.ts` (only depends
 * on `@qlan-ro/mainframe-types`). TODO(dedup): lift to a shared bundleable
 * package alongside `convert-message` — tracked in MIGRATION-TRACKER.
 */
import type { AdapterModel, EffortLevel, FeatureKey, ProviderConfig } from '@qlan-ro/mainframe-types';
import { TUNABLE_FEATURES, clampEffortToSupported } from '@qlan-ro/mainframe-types';

/** Element type of the `as const` TUNABLE_FEATURES array. */
type TunableFeature = (typeof TUNABLE_FEATURES)[number];

export const EFFORT_META: Record<EffortLevel, { label: string; description: string }> = {
  none: { label: 'None', description: 'No reasoning' },
  minimal: { label: 'Minimal', description: 'Fastest, least reasoning' },
  low: { label: 'Low', description: 'Quick, straightforward' },
  medium: { label: 'Medium', description: 'Balanced speed and depth' },
  high: { label: 'High', description: 'Thorough reasoning' },
  xhigh: { label: 'Extra-high', description: 'Extra reasoning for hard tasks' },
  max: { label: 'Maximum', description: 'Maximum reasoning depth' },
  ultra: { label: 'Ultra', description: 'Maximum reasoning; delegates to sub-agents proactively.' },
};

export const FEATURE_LABELS: Record<FeatureKey, { label: string; desc: string }> = {
  fast: { label: 'Fast mode', desc: 'Faster output; may draw on usage credits' },
  ultracode: { label: 'Ultracode', desc: 'xhigh effort + dynamic workflows' },
  adaptiveThinking: { label: 'Adaptive thinking', desc: 'Claude decides when/how much to think' },
};

export function effortOptions(model: AdapterModel) {
  return (model.supportedEfforts ?? []).map((id) => ({ id, ...EFFORT_META[id] }));
}

export function visibleFeatures(model: AdapterModel) {
  return (TUNABLE_FEATURES as readonly TunableFeature[])
    .filter((f) => model[f.capability])
    .map((f) => ({
      key: f.key,
      ...FEATURE_LABELS[f.key],
    }));
}

/** What a chat that chose nothing runs at. */
export type TuningDefaults = ProviderConfig & {
  /** The effort set in the CLI's own configuration; absent when it sets none. */
  configuredEffort?: EffortLevel | 'unknown';
};

type ChatTuningFields = {
  effort?: EffortLevel | null;
  /** What the chat's live session holds (`Chat.sessionEffort`); it outranks every setting. */
  sessionEffort?: EffortLevel | null;
  fast?: boolean | null;
  ultracode?: boolean | null;
  adaptiveThinking?: boolean | null;
};

/** Effective value of a boolean feature for DISPLAY: chat override → provider default → off. */
export function effectiveFeature(
  chat: ChatTuningFields,
  provider: TuningDefaults | undefined,
  key: FeatureKey,
): boolean {
  const own = chat[key];
  if (own != null) return own;
  const f = (TUNABLE_FEATURES as readonly TunableFeature[]).find((t) => t.key === key);
  if (f == null) return false;
  return provider?.[f.providerDefault] === 'true';
}

/**
 * Display-only effort for the chip. Mirrors the resolver's ultracode→xhigh coercion
 * and the inherit precedence (chat → provider default → CLI configuration → model
 * default) for presentation WITHOUT persisting it. When ultracode is effectively on,
 * the chip shows xhigh + locks. A live session's own effort comes first: settings
 * edited since do not reach it. The value is null while what it depends on is unknown.
 */
export function displayEffort(
  chat: ChatTuningFields,
  model: AdapterModel,
  provider?: TuningDefaults,
): { value: EffortLevel | null; locked: boolean } {
  const { sessionEffort } = chat;
  const locked = effectiveFeature(chat, provider, 'ultracode') && model.supportsUltracode === true;
  if (sessionEffort) return { value: sessionEffort, locked };
  if (sessionEffort === null && !chat.effort && !chat.ultracode) return { value: null, locked };
  if (locked) return { value: 'xhigh', locked };
  const inherited = chat.effort ?? provider?.defaultEffort ?? provider?.configuredEffort;
  if (inherited === 'unknown') return { value: null, locked: false };
  const requested = inherited ?? model.defaultEffort ?? 'medium';
  const value = clampEffortToSupported(requested, model.supportedEfforts ?? [], model.defaultEffort) ?? requested;
  return { value, locked: false };
}
