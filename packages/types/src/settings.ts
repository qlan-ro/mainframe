import { z } from 'zod';
import { EFFORT_LEVELS, type EffortLevel } from './adapter.js';

export const EXECUTION_MODES = ['default', 'acceptEdits', 'auto', 'yolo'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];
export type PermissionMode = ExecutionMode | 'plan';

export interface ResolvedExecutable {
  path: string;
  source: 'config' | 'detected' | 'fallback';
  valid: boolean;
  version?: string;
}

export interface ProviderConfig {
  defaultModel?: string;
  defaultMode?: ExecutionMode;
  defaultPlanMode?: 'true' | 'false';
  executablePath?: string;
  systemPrompt?: string;
  resolvedExecutable?: ResolvedExecutable;
  defaultEffort?: EffortLevel;
  defaultFast?: 'true' | 'false';
  defaultUltracode?: 'true' | 'false';
  defaultAdaptiveThinking?: 'true' | 'false';
  personality?: 'none' | 'friendly' | 'pragmatic';
  reasoningSummary?: 'auto' | 'concise' | 'detailed' | 'none';
  /** Model the CLI uses for its own background calls on a CLIProxyAPI session,
   *  whose catalog has no Haiku to fall back on. Empty = pick from the catalog. */
  cliproxySmallFastModel?: string;
  /** Set by the daemon once CLIProxyAPI offered models on this worker. */
  cliproxyEverRan?: 'true';
}

/**
 * Patch shape for updating provider settings. The enum-valued fields additionally
 * accept `''` — the clear sentinel the server deletes on (→ the chat inherits the
 * model default). Use this for the update path instead of casting `''` into the
 * persisted `ProviderConfig`, whose unions don't include it.
 */
export type ProviderConfigUpdate = Omit<
  Partial<ProviderConfig>,
  | 'cliproxyEverRan'
  | 'defaultEffort'
  | 'defaultFast'
  | 'defaultUltracode'
  | 'defaultAdaptiveThinking'
  | 'personality'
  | 'reasoningSummary'
> & {
  defaultEffort?: EffortLevel | '';
  defaultFast?: 'true' | 'false' | '';
  defaultUltracode?: 'true' | 'false' | '';
  defaultAdaptiveThinking?: 'true' | 'false' | '';
  personality?: 'none' | 'friendly' | 'pragmatic' | '';
  reasoningSummary?: 'auto' | 'concise' | 'detailed' | 'none' | '';
};

export interface NotificationConfig {
  chat: { taskComplete: boolean; sessionError: boolean; attentionRequest: boolean };
  permission: { toolRequest: boolean; userQuestion: boolean; planApproval: boolean };
  other: { plugin: boolean };
}

export const UPDATE_CHANNELS = ['stable', 'prerelease'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

/** Minutes the UI offers for the idle history release; `null` is never. */
export const HISTORY_RELEASE_MINUTE_OPTIONS = [5, 10, 30, 60] as const;
export const HISTORY_RELEASE_DEFAULT_MINUTES = 10;
/** The largest idle time the daemon accepts (one day). */
export const HISTORY_RELEASE_MAX_MINUTES = 1440;

/**
 * How long a chat nobody views or uses keeps its history in the daemon's
 * memory. `idleMinutes: null` keeps it until the two-hour idle offload.
 */
export interface HistoryReleaseConfig {
  idleMinutes: number | null;
}

/** What uses the apps for every chat. Without an effort the model has its provider's default. */
export interface ComputerModel {
  adapterId: string;
  model: string;
  effort?: EffortLevel;
  fast?: boolean;
}

export interface ComputerUseConfig {
  /** Whether chats may ask to see and control a Mac app. Each app still needs approval. */
  enabled: boolean;
  /** Absent: each chat uses the apps with its own model. */
  model?: ComputerModel;
}

export interface GeneralConfig {
  computerUse: ComputerUseConfig;
  idleCompaction: { enabled: boolean };
  historyRelease: HistoryReleaseConfig;
  worktreeDir: string;
  notifications: NotificationConfig;
  updateChannel: UpdateChannel;
  /** Adapter id used to seed new chats. `null` = auto-pick the first installed adapter. */
  defaultAdapterId: string | null;
}

export const NOTIFICATION_DEFAULTS: NotificationConfig = {
  chat: { taskComplete: true, sessionError: true, attentionRequest: true },
  permission: { toolRequest: true, userQuestion: true, planApproval: true },
  other: { plugin: true },
};

export const GENERAL_DEFAULTS: GeneralConfig = {
  computerUse: { enabled: false },
  idleCompaction: { enabled: false },
  historyRelease: { idleMinutes: HISTORY_RELEASE_DEFAULT_MINUTES },
  worktreeDir: '.worktrees',
  notifications: NOTIFICATION_DEFAULTS,
  updateChannel: 'stable',
  defaultAdapterId: null,
};

const notificationPatchSchema = z.object({
  chat: z
    .object({
      taskComplete: z.boolean().optional(),
      sessionError: z.boolean().optional(),
      attentionRequest: z.boolean().optional(),
    })
    .optional(),
  permission: z
    .object({
      toolRequest: z.boolean().optional(),
      userQuestion: z.boolean().optional(),
      planApproval: z.boolean().optional(),
    })
    .optional(),
  other: z.object({ plugin: z.boolean().optional() }).optional(),
});
export const IdleCompactionConfigSchema = z.object({ enabled: z.boolean() });
const ComputerModelSchema = z.object({
  adapterId: z.string(),
  model: z.string(),
  effort: z.enum(EFFORT_LEVELS).optional(),
  fast: z.boolean().optional(),
});
export const ComputerUseConfigSchema = z.object({ enabled: z.boolean(), model: ComputerModelSchema.optional() });
/** `model: null` is each chat's own model again; a key left out stays as it is. */
const ComputerUsePatchSchema = z.object({
  enabled: z.boolean().optional(),
  model: ComputerModelSchema.nullable().optional(),
});
export const HistoryReleaseConfigSchema = z
  .object({
    idleMinutes: z.number().int().min(1).max(HISTORY_RELEASE_MAX_MINUTES).nullable(),
  })
  .strict();
export const GeneralConfigSchema = z
  .object({
    worktreeDir: z.string(),
    notifications: z.object({
      chat: z.object({ taskComplete: z.boolean(), sessionError: z.boolean(), attentionRequest: z.boolean() }),
      permission: z.object({ toolRequest: z.boolean(), userQuestion: z.boolean(), planApproval: z.boolean() }),
      other: z.object({ plugin: z.boolean() }),
    }),
    updateChannel: z.enum(UPDATE_CHANNELS),
    defaultAdapterId: z.string().nullable(),
    computerUse: ComputerUseConfigSchema.default({ enabled: false }),
    idleCompaction: IdleCompactionConfigSchema.default({ enabled: false }),
    historyRelease: HistoryReleaseConfigSchema.default({ idleMinutes: HISTORY_RELEASE_DEFAULT_MINUTES }),
  })
  .passthrough();
export const GeneralConfigPatchSchema = z.object({
  worktreeDir: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z0-9._-]+$/)
    .optional(),
  notifications: notificationPatchSchema.optional(),
  updateChannel: z.enum(UPDATE_CHANNELS).optional(),
  defaultAdapterId: z.string().nullable().optional(),
  computerUse: ComputerUsePatchSchema.optional(),
  idleCompaction: IdleCompactionConfigSchema.optional(),
  historyRelease: HistoryReleaseConfigSchema.optional(),
});
export type GeneralConfigPatch = z.infer<typeof GeneralConfigPatchSchema>;
