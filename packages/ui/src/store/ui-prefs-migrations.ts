import { sanitizeShowRunningSteps } from '@qlan-ro/mainframe-client-core/transcript/running-steps';

export {
  sanitizeShowRunningSteps,
  SHOW_RUNNING_STEPS_DEFAULT,
} from '@qlan-ro/mainframe-client-core/transcript/running-steps';

/** Matches the sidebar primitive's `SIDEBAR_WIDTH` (316px) — the un-dragged default. */
export const SIDEBAR_DEFAULT_WIDTH = 316;
/** The left rail that stood beside the sidebar before v11. */
const RAIL_WIDTH = 56;
/** The default before v8; a persisted copy of it migrates to v8's. */
const SIDEBAR_LEGACY_DEFAULT_WIDTH = 256;
const SIDEBAR_V8_DEFAULT_WIDTH = 260;

/** The pre-v8 stacked panels — kept only so the v8 migration can name them. */
type LegacySessionPanelId = 'session' | 'activity' | 'launch' | 'tasks';

/** The un-dragged cap of the transcript column and the composer: 740px of content plus 2 × 20px padding. */
export const TRANSCRIPT_DEFAULT_WIDTH = 780;
/** The default before v9; a persisted copy of it migrates to the new default. */
const TRANSCRIPT_LEGACY_DEFAULT_WIDTH = 680;
const TRANSCRIPT_MIN_WIDTH = 480;
const TRANSCRIPT_MAX_WIDTH = 1600;

export function clampTranscriptWidth(width: number): number {
  if (!Number.isFinite(width)) return TRANSCRIPT_DEFAULT_WIDTH;
  return Math.round(Math.min(TRANSCRIPT_MAX_WIDTH, Math.max(TRANSCRIPT_MIN_WIDTH, width)));
}

/** Whole turns loaded when a chat opens and for each older page. */
export const HISTORY_TURNS_DEFAULT = 10;
export const HISTORY_TURNS_MIN = 2;
export const HISTORY_TURNS_MAX = 50;

export function clampHistoryTurns(turns: unknown): number {
  if (typeof turns !== 'number' || !Number.isFinite(turns)) return HISTORY_TURNS_DEFAULT;
  return Math.round(Math.min(HISTORY_TURNS_MAX, Math.max(HISTORY_TURNS_MIN, turns)));
}

/** The pre-v8 per-card defaults — the session card alone opened by default. */
const LEGACY_PANEL_DEFAULTS: Record<LegacySessionPanelId, boolean> = {
  session: true,
  activity: false,
  launch: false,
  tasks: false,
};

/**
 * v8: the four stacked cards became one docked panel, so their four open bits
 * collapse to one — open if ANY card was open (an absent key reads as that
 * card's old default). The legacy 256px default width maps to the new 260;
 * a width the user dragged to is left alone.
 */
function migrateToV8(next: Record<string, unknown>): void {
  const raw = next.sessionPanelOpen;
  if (typeof raw !== 'boolean') {
    const legacy = (raw ?? {}) as Partial<Record<LegacySessionPanelId, boolean>>;
    next.sessionPanelOpen = (Object.keys(LEGACY_PANEL_DEFAULTS) as LegacySessionPanelId[]).some(
      (id) => legacy[id] ?? LEGACY_PANEL_DEFAULTS[id],
    );
  }
  if (next.sidebarWidth === SIDEBAR_LEGACY_DEFAULT_WIDTH) next.sidebarWidth = SIDEBAR_V8_DEFAULT_WIDTH;
}

/**
 * v9: the column default grew to the composer's 740px of content, and the
 * provider-switch confirmation (with its "Don't ask again") is gone.
 */
function migrateToV9(next: Record<string, unknown>): void {
  if (next.transcriptWidth === TRANSCRIPT_LEGACY_DEFAULT_WIDTH) next.transcriptWidth = TRANSCRIPT_DEFAULT_WIDTH;
  delete next.dontConfirmProviderSwitch;
}

/** v11: the sidebar took over the rail's column, so the content keeps its place in the window. */
function migrateToV11(next: Record<string, unknown>): void {
  if (typeof next.sidebarWidth === 'number') next.sidebarWidth += RAIL_WIDTH;
}

export const UI_PREFS_VERSION = 11;

export function migrateUiPrefs(persisted: unknown, version: number): unknown {
  if (persisted === null || typeof persisted !== 'object' || version >= UI_PREFS_VERSION) return persisted;
  const next = { ...(persisted as Record<string, unknown>) };
  if (version < 2) {
    // v2 retired the bottom Context/Skills/Agents panel; its two keys are
    // dropped so a stale tab/height can never rehydrate into the new panel.
    delete next.bottomPanelTab;
    delete next.bottomPanelHeight;
  }
  if (version < 4) {
    delete next.inspectorVisible;
    delete next.workspaceFilesCollapsed;
  }
  if (version < 5) {
    // v5 split Activity/Launch out of the session card into stacked panels:
    // their old section bits become panel bits, and the whole-card collapse
    // becomes the session panel's own open bit.
    const sections = { ...(next.sessionPanelSections as Record<string, unknown> | undefined) };
    next.sessionPanelOpen = {
      ...(typeof sections.activity === 'boolean' ? { activity: sections.activity } : {}),
      ...(typeof sections.launch === 'boolean' ? { launch: sections.launch } : {}),
      ...(next.sessionPanelCollapsed === true ? { session: false } : {}),
    };
    delete sections.activity;
    delete sections.launch;
    next.sessionPanelSections = sections;
    delete next.sessionPanelCollapsed;
  }
  if (version < 6) {
    delete next.collapsedSidebarSections;
    delete next.rightClickHintDismissed;
  }
  if (version < 8) migrateToV8(next);
  if (version < 9) migrateToV9(next);
  if (version < 11) migrateToV11(next);
  next.showRunningSteps = sanitizeShowRunningSteps(next.showRunningSteps);
  return next;
}
