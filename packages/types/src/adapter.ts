import type { PermissionOption } from './acp/permission.js';
import type { ExecutionMode, PermissionMode } from './settings.js';

export interface MessageMetadata {
  model?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

export interface SessionResult {
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
  /**
   * Tokens occupying the context window at the turn's last model call
   * (input + cache tokens of the final parent assistant message).
   * `null` = the adapter knows the size is unknown this turn (e.g. error
   * turn with no assistant usage) — do NOT estimate it from `usage`, which
   * may be a cumulative multi-call total. Absent (undefined) = legacy
   * adapter; `usage` remains the best available approximation.
   */
  contextTokens?: number | null;
  subtype?: string;
  result?: string;
  is_error?: boolean;
}

/**
 * What a fork's first spawn resumes from: the parent's provider session id
 * (never itself a resume target) plus whatever pins the fork point (Claude: a
 * snapshot transcript path). See `mainframe-adapter-claude::fork` (todo #343).
 */
export interface ForkSource {
  sourceSessionId: string;
  resumePath?: string;
  /**
   * The parent turn a Codex fork is pinned through (inclusive); mirrors the
   * Rust `ForkSource.last_turn_id` (todo #368). Absent for an adapter with no
   * turn-granular pin (Claude's snapshot-copy fork) or when the pin covers
   * every turn the parent had at click time.
   */
  lastTurnId?: string;
}

export interface SessionOptions {
  projectPath: string;
  chatId?: string; // Claude session ID for resume (CLI-side identifier)
  mainframeChatId: string; // Mainframe-side chat identifier — used by tracker/WS/routes
  /**
   * Set only for a fork's spawn (own session id absent, or present but its
   * transcript missing). Populated from `chats.pending_fork` (todo #343).
   */
  forkSource?: ForkSource;
}

export interface SessionSpawnOptions {
  model?: string;
  permissionMode?: ExecutionMode;
  planMode?: boolean;
  executablePath?: string;
  systemPrompt?: string;
  tuning?: import('./chat.js').ResolvedTuning;
  /**
   * Set only for a temporary chat whose adapter reports
   * `AdapterCapabilities.noPersistence`. Never set for a non-temporary chat or
   * for an adapter without the capability. A no-persistence spawn never
   * carries a resume target (todo #346).
   */
  noPersistence?: boolean;
}

export interface AdapterProcess {
  id: string;
  adapterId: string;
  chatId: string;
  pid: number;
  status: 'starting' | 'ready' | 'running' | 'stopped' | 'error';
  projectPath: string;
  model?: string;
}

export type ControlBehavior = 'allow' | 'deny';

export type ControlDestination = 'userSettings' | 'projectSettings' | 'localSettings' | 'session' | 'cliArg';

/**
 * A control rule update to save for future tool uses. A request's suggestions may
 * also hold shapes not listed here (the daemon passes on what it cannot read), and
 * an answer never may: the daemon takes those out, and modes wider than `acceptEdits`.
 */
export type ControlUpdate =
  | {
      type: 'addRules';
      rules: { toolName: string; ruleContent?: string }[];
      behavior: 'allow' | 'deny' | 'ask';
      destination: ControlDestination;
    }
  | {
      type: 'replaceRules';
      rules: { toolName: string; ruleContent?: string }[];
      behavior: 'allow' | 'deny' | 'ask';
      destination: ControlDestination;
    }
  | {
      type: 'removeRules';
      rules: { toolName: string; ruleContent?: string }[];
      behavior: 'allow' | 'deny' | 'ask';
      destination: ControlDestination;
    }
  | { type: 'setMode'; mode: PermissionMode; destination: ControlDestination }
  | { type: 'addDirectories'; directories: string[]; destination: ControlDestination }
  | { type: 'removeDirectories'; directories: string[]; destination: ControlDestination };

export interface ControlRequest {
  requestId: string;
  toolName: string;
  toolUseId: string;
  input: Record<string, unknown>;
  suggestions: ControlUpdate[];
  decisionReason?: string;
  /**
   * The adapter's own ordered option list (todo #350 plan task 7). Absent
   * keeps Claude's derived allow-once/allow-always/reject-once triad; Codex
   * sets it with its real accept/acceptForSession/decline or question
   * choices.
   */
  options?: PermissionOption[];
}

/**
 * Whether a granted permission covers just this call or the rest of the
 * session (todo #350 plan task 7).
 */
export type PermissionScope = 'once' | 'session';

export interface ControlResponse {
  questionAnswers?: Record<string, { options: string[]; other?: string; otherIndex?: number; notes?: string }>;
  requestId: string;
  toolUseId: string;
  toolName?: string;
  behavior: ControlBehavior;
  updatedInput?: Record<string, unknown>;
  updatedPermissions?: ControlUpdate[];
  message?: string;
  executionMode?: ExecutionMode;
  clearContext?: boolean;
  scope?: PermissionScope;
}

export interface ContextUsage {
  percentage: number;
  totalTokens: number;
  maxTokens: number;
  /** What fills the window; the daemon keeps it and serves it as `ContextBreakdown`. */
  breakdown?: ContextCategory[];
  /** Tokens at which the agent compacts by itself; absent when it does not or has not said. */
  autoCompactTokens?: number;
}

/** How a slice occupies the window: counted as used, held back for auto-compaction, or free. */
export type ContextCategoryKind = 'used' | 'buffer' | 'free';

/** One slice of the context window, as Claude Code's `/context` reports it. */
export interface ContextCategory {
  /** Stable provider key (`system_prompt`, `messages`, ...). */
  id: string;
  label: string;
  tokens: number;
  kind: ContextCategoryKind;
}

/**
 * `GET /api/chats/:id/context-breakdown`: the last breakdown and the totals it
 * was measured with, or `null` when the adapter reported none.
 */
export interface ContextBreakdown {
  totalTokens: number;
  maxTokens: number;
  autoCompactTokens?: number;
  categories: ContextCategory[];
}

export interface QuotaWindow {
  kind: 'session' | 'weekly' | 'weekly-model';
  usedPercent: number;
  resetsAt: number | null;
  label?: string;
  /**
   * When this window last carried real data (epoch ms). Anchors the synthesized
   * null-reset ceiling per-window so a data-free push can't float it forward.
   * Omitted when absent; the blob-level observedAt is the fallback.
   */
  observedAt?: number;
}

export interface ProviderQuota {
  status: 'ok' | 'unknown';
  session?: QuotaWindow;
  weekly?: QuotaWindow;
  modelWindows: QuotaWindow[];
  observedAt: number;
  accountIdentity?: string;
}

export interface DetectedPr {
  url: string;
  owner: string;
  repo: string;
  number: number;
  source: 'created' | 'mentioned';
}

export interface SessionSink {
  onInit(sessionId: string): void;
  onMessage(content: import('./chat.js').MessageContent[], metadata?: MessageMetadata): void;
  onToolResult(content: import('./chat.js').MessageContent[]): void;
  onPermission(request: ControlRequest): void;
  onResult(data: SessionResult): void;
  onExit(code: number | null): void;
  onError(error: Error): void;
  onCompact(): void;
  onCompactStart(): void;
  onContextUsage(usage: ContextUsage): void;
  onPlanFile(filePath: string): void;
  onSkillFile(entry: import('./context.js').SkillFileEntry): void;
  onQueuedProcessed(uuid: string): void;
  onTodoUpdate(todos: import('./chat.js').TodoItem[]): void;
  onPrDetected(pr: DetectedPr): void;
  /** CLI-synthesized feedback text (e.g. unknown-command errors) shown as system messages. */
  onCliMessage(text: string): void;
  /** A skill was loaded via slash-command; show a collapsible skill card instead of raw text. */
  onSkillLoaded(entry: { skillName: string; path: string; content: string }): void;
  /**
   * Inline content blocks from a subagent stream event under the parent assistant
   * message that owns the matching Agent/Task tool_use. Caller must have stamped
   * each block's `.parentToolUseId` field with the same value passed as the
   * `parentToolUseId` argument so the display pipeline can group them under the
   * matching Task card. Implementations must no-op silently if `parentToolUseId`
   * does not match any known tool_use block.
   */
  onSubagentChild(parentToolUseId: string, blocks: import('./chat.js').MessageContent[]): void;
  /** Non-fatal: the CLI reported the workspace is untrusted (advisory, run continues). */
  onTrustRequired?(projectPath: string): void;
  /** Account-wide provider plan quota (not context-window usage); no chatId — mirrors onContextUsage. */
  onProviderQuota?(adapterId: string, quota: ProviderQuota): void;
}

export interface AdapterSession {
  readonly id: string;
  readonly adapterId: string;
  readonly projectPath: string;
  readonly isSpawned: boolean;
  /**
   * True when the adapter's protocol echoes a per-message replay ack that
   * Mainframe can use to drive `sink.onQueuedProcessed(uuid)` — e.g. the
   * Claude CLI's `isReplay` user event over stream-json. Adapters whose
   * `sendMessage` consumes the message synchronously (Codex `turn/start`,
   * Claude SDK `streamFollowUp`) leave this `false` (or undefined). The
   * chat-manager only enrolls a message in `queuedRefs` when this is true,
   * so chats on non-acknowledging adapters never get stuck in
   * `processState='working'` waiting for an ack that will never arrive.
   */
  readonly supportsReplayAck?: boolean;

  /**
   * Epoch ms of last protocol activity (stdin write or stdout event). Optional
   * — adapters that don't track activity may omit it, in which case the
   * idle-eviction scanner treats the session as always-active.
   */
  readonly lastActivityAt?: number;

  spawn(options?: SessionSpawnOptions, sink?: SessionSink): Promise<AdapterProcess>;
  kill(): Promise<void>;
  getProcessInfo(): AdapterProcess | null;

  sendMessage(message: string, images?: { mediaType: string; data: string }[], uuid?: string): Promise<void>;
  respondToPermission(response: ControlResponse): Promise<void>;
  interrupt(): Promise<void>;
  setModel(model: string): Promise<void>;
  setPermissionMode(mode: ExecutionMode): Promise<void>;
  setPlanMode(on: boolean): Promise<void>;
  cancelQueuedMessage(uuid: string): Promise<boolean>;
  getContextFiles(): { global: import('./context.js').ContextFile[]; project: import('./context.js').ContextFile[] };
  loadHistory(): Promise<import('./chat.js').ChatMessage[]>;
  extractPlanFiles(): Promise<string[]>;
  extractSkillFiles(): Promise<import('./context.js').SkillFileEntry[]>;

  /** Stop a running background task by id. Rejects when the adapter cannot stop it. */
  stopBackgroundTask(taskId: string): Promise<void>;

  /** Apply a fully-resolved tuning to a live session. */
  applyTuning?(tuning: import('./chat.js').ResolvedTuning): Promise<void>;
}

export interface AdapterInfo {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  version?: string;
  models: AdapterModel[];
  /** Monotonic per-adapter counter, bumped on every models change. Absent on legacy/mobile payloads. */
  modelsRevision?: number;
  /** Provenance of `models`: 'probed' = live CLI catalog, 'fallback' = static list. Absent on legacy payloads. */
  catalogSource?: 'probed' | 'fallback';
  capabilities: {
    planMode: boolean;
    /** Supports the CLI's native `auto` permission mode. Absent means unsupported (mobile-additive). */
    autoMode?: boolean;
    /**
     * The adapter's CLI has a native mechanism to run a session without writing
     * a vendor transcript (Claude `--no-session-persistence`, Codex
     * `thread/start.ephemeral`), verified interactively (todo #346 spike). The
     * chat layer and the UI must key off this flag, never an adapter id.
     * Always present on the wire (the daemon never omits it); optional here,
     * like `autoMode`, only so existing fixtures that build a bare
     * `capabilities` object don't all need updating in this change — absent
     * means false.
     */
    noPersistence?: boolean;
    /** Can branch this chat's conversation into a new chat (todo #343). Absent means unsupported. */
    fork?: boolean;
    /** Can fold a message into a running turn (C9). Absent means unsupported. */
    steer?: boolean;
  };
  /**
   * Why `capabilities.fork` is currently false (todo #368), e.g. a CLI below
   * the version that introduced the fork RPC. Mirrors the Rust
   * `AdapterInfo.fork_unavailable_reason`. Absent when fork is available or
   * the adapter has no version-gated fork story.
   */
  forkUnavailableReason?: string;
  /**
   * Where the last check looked for the CLI. `config` is the path the user set:
   * with `installed: false`, that path does not work, whatever PATH holds.
   * Absent before the first check and from older daemons.
   */
  executableSource?: import('./settings.js').ResolvedExecutable['source'];
}

/**
 * Full union across both CLIs. Codex ReasoningEffort = none/minimal/low/medium/high/xhigh,
 * plus 'ultra' on some models; Claude adds 'max'. The per-model `supportedEfforts` array is
 * the runtime gate.
 */
export const EFFORT_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export interface AdapterModel {
  id: string;
  label: string;
  description?: string;
  /** Concrete model id an alias entry currently resolves to (CLI probe, per-entry). */
  resolvedModel?: string;
  contextWindow?: number;
  isDefault?: boolean;
  /** Older-but-still-active model Mainframe offers beyond the CLI's own picker. */
  isOlder?: boolean;
  /** Labelled picker section this model belongs to; absent = the adapter's main list. */
  group?: string;
  /** Dynamic, per-model. Empty/absent → model has no effort control. */
  supportedEfforts?: EffortLevel[];
  defaultEffort?: EffortLevel;
  supportsFast?: boolean;
  supportsUltracode?: boolean;
  supportsAdaptiveThinking?: boolean;
  supportsPersonality?: boolean;
}

/**
 * Single source of truth for the boolean tuning features. Resolver clamp, Claude
 * flag-settings mapping, and renderer gating all iterate this — no per-feature branches.
 */
export const TUNABLE_FEATURES = [
  { key: 'fast', capability: 'supportsFast', claudeSetting: 'fastMode', providerDefault: 'defaultFast' },
  {
    key: 'ultracode',
    capability: 'supportsUltracode',
    claudeSetting: 'ultracode',
    providerDefault: 'defaultUltracode',
  },
  {
    key: 'adaptiveThinking',
    capability: 'supportsAdaptiveThinking',
    claudeSetting: 'alwaysThinkingEnabled',
    providerDefault: 'defaultAdaptiveThinking',
  },
] as const;

export type FeatureKey = (typeof TUNABLE_FEATURES)[number]['key'];

const EFFORT_RANK: Record<EffortLevel, number> = {
  none: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
  ultra: 7,
};

/**
 * Clamp a requested effort to what a model supports — the single source of truth used
 * by BOTH the core resolver (at spawn/apply) and the renderer (for display), so the
 * composer chip can never disagree with what the server resolves.
 *
 *   requested ∈ supported            → requested
 *   else defaultEffort ∈ supported   → defaultEffort
 *   else highest supported ≤ requested (then lowest supported)
 *   supported empty (no effort)      → null
 */
export function clampEffortToSupported(
  requested: EffortLevel,
  supported: readonly EffortLevel[],
  defaultEffort?: EffortLevel,
): EffortLevel | null {
  if (supported.length === 0) return null;
  if (supported.includes(requested)) return requested;
  if (defaultEffort && supported.includes(defaultEffort)) return defaultEffort;
  const below = supported
    .filter((e) => EFFORT_RANK[e] <= EFFORT_RANK[requested])
    .sort((a, b) => EFFORT_RANK[b] - EFFORT_RANK[a]);
  return below[0] ?? [...supported].sort((a, b) => EFFORT_RANK[a] - EFFORT_RANK[b])[0] ?? null;
}

/** What a chat that chose no model or effort runs at: its live session's values, else the CLI's own. */
export interface CliDefaults {
  /** Null when the adapter does not report one. */
  model: string | null;
  /** Null when the CLI's configuration sets none, or the live session cannot tell. */
  effort: EffortLevel | null;
}

export interface ExternalSession {
  sessionId: string; // CLI's native session UUID
  adapterId: string; // Which adapter discovered this session
  projectPath: string; // Project root the session was attributed to (Mainframe-side)
  cwd?: string; // Working directory the session actually ran in (worktree, subdir, or root)
  firstPrompt?: string; // First user message (truncated)
  title?: string; // Resolved display title (name > firstPrompt > synthetic)
  name?: string; // Name the session has in its CLI (customTitle > aiTitle > summary); an import keeps it
  messageCount?: number;
  createdAt: string; // ISO-8601
  modifiedAt: string;
  gitBranch?: string;
  model?: string;
}

/**
 * A page of importable external sessions.
 * `total` is the candidate (stat-only) count; `nextOffset` is the offset to
 * request next, or null when the candidate list is exhausted.
 */
export interface ExternalSessionPage {
  sessions: ExternalSession[];
  total: number;
  nextOffset: number | null;
}

export interface Adapter {
  id: string;
  name: string;
  readonly capabilities: {
    planMode: boolean;
    /** Supports the CLI's native `auto` permission mode. Absent means unsupported (mobile-additive). */
    autoMode?: boolean;
    /** See `AdapterInfo.capabilities.noPersistence` (todo #346). */
    noPersistence?: boolean;
    /** Can branch this chat's conversation into a new chat (todo #343). Absent means unsupported. */
    fork?: boolean;
    /** Can fold a message into a running turn (C9). Absent means unsupported. */
    steer?: boolean;
  };

  isInstalled(): Promise<boolean>;
  getVersion(): Promise<string | null>;
  listModels(): Promise<AdapterModel[]>;
  probeModels?(executablePath?: string): Promise<AdapterModel[] | null>;
  /** Synchronous static fallback catalog for instant, spawn-free startup seeding. */
  getFallbackModels?(): AdapterModel[];

  createSession(options: SessionOptions): AdapterSession;
  killAll(): void;
  getToolCategories?(): import('./display.js').ToolCategories;

  /**
   * Generate a friendly chat title from the first user message, via a cheap
   * one-shot model call. `binary` is the resolved CLI path from the
   * `<adapterId>.titleBinary` setting. Adapters without a cheap, side-effect-free
   * title model omit this — callers then keep the deterministic truncated title
   * (`deriveTitleFromMessage`) rather than cross-spawning another vendor's CLI.
   */
  generateTitle?(content: string, binary: string): Promise<string | null>;

  getContextFiles?(projectPath: string): {
    global: import('./context.js').ContextFile[];
    project: import('./context.js').ContextFile[];
  };

  listSkills?(projectPath: string): Promise<import('./skill.js').Skill[]>;
  listAgents?(projectPath: string): Promise<import('./skill.js').AgentConfig[]>;
  listCommands?(): import('./command.js').CustomCommand[];
  createSkill?(projectPath: string, input: import('./skill.js').CreateSkillInput): Promise<import('./skill.js').Skill>;
  updateSkill?(skillId: string, projectPath: string, content: string): Promise<import('./skill.js').Skill>;
  deleteSkill?(skillId: string, projectPath: string): Promise<void>;
  createAgent?(
    projectPath: string,
    input: import('./skill.js').CreateAgentInput,
  ): Promise<import('./skill.js').AgentConfig>;
  updateAgent?(agentId: string, projectPath: string, content: string): Promise<import('./skill.js').AgentConfig>;
  deleteAgent?(agentId: string, projectPath: string): Promise<void>;
  listExternalSessions?(
    projectPath: string,
    excludeSessionIds: string[],
    opts?: { offset?: number; limit?: number },
  ): Promise<ExternalSessionPage>;

  /**
   * Whether the CLI's transcript for `sessionId` still exists on disk.
   * Returns `null` when presence cannot be determined (e.g. the adapter's own
   * registry is unreadable) — callers must treat `null` as "don't flag".
   */
  isTranscriptPresent?(
    sessionId: string,
    projectPath: string,
    sessionFilePath?: string | null,
  ): Promise<boolean | null>;

  /**
   * Factory for an adapter-specific plan-mode action handler.
   *
   * Returns `unknown` here to avoid a core→types dependency cycle — core casts
   * the result to `PlanModeActionHandler` (defined in
   * `packages/core/src/chat/plan-mode-actions.ts`).
   */
  createPlanModeHandler?(): unknown;
}
