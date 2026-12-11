/**
 * Pure model-tuning selectors for the composer config sheets.
 *
 * Every visible control is a pure function of the SELECTED model's advertised
 * capabilities (`supportedEfforts`, `supports*`) — nothing hardcoded per provider.
 * Mirrors the daemon resolver's clamp + ultracode→xhigh coercion + inherit
 * precedence (chat → provider default → CLI configuration → model default) so
 * the chip can never disagree with what actually spawns.
 *
 * Ported from `packages/ui/.../lib/model-tuning.ts` (desktop). Only depends on
 * `@qlan-ro/mainframe-types`; keep the two in sync until they're lifted to a
 * shared bundleable package.
 */
import type { AdapterModel, EffortLevel, FeatureKey, ProviderConfig } from '@qlan-ro/mainframe-types';
import { TUNABLE_FEATURES, clampEffortToSupported } from '@qlan-ro/mainframe-types';

type TunableFeature = (typeof TUNABLE_FEATURES)[number];

export const FEATURE_LABELS: Record<FeatureKey, { label: string; note: string }> = {
  fast: { label: 'Fast mode', note: 'Faster output; may draw on usage credits' },
  ultracode: { label: 'Ultracode', note: 'xhigh effort + dynamic workflows' },
  adaptiveThinking: { label: 'Adaptive thinking', note: 'Claude decides when and how much to think' },
};

export interface VisibleFeature {
  key: FeatureKey;
  label: string;
  note: string;
}

/** Features the SELECTED model actually supports, in canonical order. */
export function visibleFeatures(model: AdapterModel): VisibleFeature[] {
  return (TUNABLE_FEATURES as readonly TunableFeature[])
    .filter((f) => model[f.capability])
    .map((f) => ({ key: f.key, ...FEATURE_LABELS[f.key] }));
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
 * Display-only effort for the chip/sheet. Mirrors the resolver's ultracode→xhigh
 * coercion and the inherit precedence (chat → provider default → CLI
 * configuration → model default → medium) for presentation WITHOUT persisting
 * it. When ultracode is effectively on, the value is forced to xhigh and locked.
 * A live session's own effort comes first: settings edited since do not reach it.
 * The value is null while what it depends on is unknown.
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
