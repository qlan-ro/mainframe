import type { ComposerAdapter } from '../../../store/adapters';
import type { Chat, EffortLevel, ExecutionMode, ProviderConfig } from '@qlan-ro/mainframe-types';
import { MV_ADAPTERS, MV_DARK } from '../../../theme/tokens';
import { matchCatalogModel } from '../../../lib/model-catalog';

/** Neutral provider dot when an adapter isn't in the fetched catalog. */
export const FALLBACK_ADAPTER_COLOR = MV_DARK.accent;

export interface CatalogModel {
  id: string;
  label: string;
  /** The provider's own words, such as "Opus 5.5 · Most capable for complex work". */
  description?: string;
  isOlder?: boolean;
  /** The endpoint it comes from, when that is not the provider itself. */
  group?: string;
  isDefault?: boolean;
  /** The concrete model an alias row runs. */
  resolvedModel?: string;
  supportedEfforts: EffortLevel[];
  defaultEffort?: EffortLevel;
  supportsFast?: boolean;
  supportsUltracode?: boolean;
  supportsAdaptiveThinking?: boolean;
}

export interface CatalogProvider {
  id: string;
  name: string;
  color: string;
  planMode: boolean;
  autoMode?: boolean;
  models: CatalogModel[];
}

export function buildProviders(adapters: readonly ComposerAdapter[]): CatalogProvider[] {
  return adapters
    .filter((a) => a && a.id && (a.models?.length ?? 0) > 0)
    .map((a) => ({
      id: a.id,
      name: a.name ?? MV_ADAPTERS[a.id]?.label ?? a.id,
      color: MV_ADAPTERS[a.id]?.c ?? FALLBACK_ADAPTER_COLOR,
      planMode: a.capabilities?.planMode ?? false,
      autoMode: a.capabilities?.autoMode ?? false,
      models: (a.models ?? []).map((m) => ({
        id: m.id,
        label: m.label ?? m.id,
        description: m.description,
        isOlder: m.isOlder,
        group: m.group,
        isDefault: m.isDefault,
        resolvedModel: m.resolvedModel,
        supportedEfforts: m.supportedEfforts ?? [],
        defaultEffort: m.defaultEffort,
        supportsFast: m.supportsFast,
        supportsUltracode: m.supportsUltracode,
        supportsAdaptiveThinking: m.supportsAdaptiveThinking,
      })),
    }));
}

/**
 * Resolve the EFFECTIVE model for a chat, mirroring the desktop cascade:
 * chat.model (unless it is `default` and the CLI's model is known) → `cliModelId` → provider default → the adapter's `isDefault` model → its first model.
 * Returns a concrete model whenever the adapter has any, so the chip shows a real
 * name (never a bare "Default" placeholder) and the sheet can highlight it — even
 * when the session inherits the adapter default (`chat.model` unset).
 */
export function resolveModel(
  providers: CatalogProvider[],
  adapterId: string | undefined,
  modelId: string | undefined,
  defaultModelId: string | undefined,
  cliModelId?: string | null,
): { provider: CatalogProvider; model: CatalogModel | undefined } | null {
  const provider = providers.find((p) => p.id === adapterId) ?? (adapterId ? undefined : providers[0]);
  if (!provider) return null;
  const models = provider.models;
  const model =
    (modelId && (modelId !== 'default' || !cliModelId) ? models.find((m) => m.id === modelId) : undefined) ??
    (cliModelId
      ? (matchCatalogModel(models, cliModelId) ?? { id: cliModelId, label: cliModelId, supportedEfforts: [] })
      : undefined) ??
    (defaultModelId ? models.find((m) => m.id === defaultModelId) : undefined) ??
    models.find((m) => m.isDefault) ??
    models[0];
  return { provider, model };
}

/** No model of its own: the provider decides. */
export const inheritsModel = (model: string | undefined) => !model || model === 'default';

/**
 * What the composer shows for a session that does not exist yet, and so what its first message runs with.
 * Effort and features stay unset until chosen: the daemon resolves those per run.
 */
export function newSessionSettings(
  draft: Partial<Chat>,
  providers: CatalogProvider[],
  saved: ProviderConfig | undefined,
): Partial<Chat> {
  const shown = resolveModel(providers, draft.adapterId, draft.model, saved?.defaultModel)?.model?.id;
  // Codex reads an inherited model from its own configuration, which `default` stands for.
  const byCli = draft.adapterId === 'codex' && inheritsModel(draft.model || saved?.defaultModel);
  return {
    ...draft,
    model: shown && byCli ? 'default' : (shown ?? draft.model),
    permissionMode: draft.permissionMode ?? saved?.defaultMode ?? 'default',
    planMode: draft.planMode ?? saved?.defaultPlanMode === 'true',
  };
}

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra-high',
  max: 'Maximum',
  ultra: 'Ultra',
};

export const EFFORT_NOTES: Record<EffortLevel, string> = {
  none: 'No extended reasoning',
  minimal: 'Minimal reasoning',
  low: 'Light reasoning',
  medium: 'Balanced',
  high: 'Thorough reasoning',
  xhigh: 'Deepest standard tier',
  max: 'Unbounded — slowest',
  ultra: 'Maximum reasoning, delegates to sub-agents',
};

export interface PermModeDef {
  id: ExecutionMode;
  label: string;
  note: string;
  /** Token key on MVTheme used to tint the shield. */
  tint: 'green' | 'amber' | 'red';
}

export const PERM_MODES: PermModeDef[] = [
  { id: 'default', label: 'Interactive', note: 'Approve every action', tint: 'green' },
  { id: 'acceptEdits', label: 'Auto-edits', note: 'Edits auto-applied; commands ask', tint: 'amber' },
  { id: 'auto', label: 'Auto', note: 'The agent decides what needs approval', tint: 'amber' },
  { id: 'yolo', label: 'Unattended', note: 'Edits, runs commands and goes online. Never asks', tint: 'red' },
];

/** Codex runs commands inside the project folder on its own once edits are allowed. */
export function permNote(mode: PermModeDef, adapterId: string | undefined): string {
  return mode.id === 'acceptEdits' && adapterId === 'codex'
    ? 'Edits and commands in the project folder run; others ask'
    : mode.note;
}

export function permDef(mode: ExecutionMode | undefined): PermModeDef {
  return PERM_MODES.find((p) => p.id === mode) ?? PERM_MODES[0]!;
}
