import { resetBotDirectories } from '@/features/projects/bot-directory';
/**
 * resetDaemonScopedStores — clears all daemon-scoped zustand singletons.
 *
 * Zustand stores are module singletons that survive a React remount. When the
 * active daemon switches, in-memory state seeded by daemon A (chat ids, unread
 * markers, process statuses, provider configs, etc.) would bleed into daemon B
 * unless explicitly cleared. This function resets each daemon-scoped store to
 * its documented initial state, mirroring what a fresh page-load would produce
 * for that daemon.
 *
 * Call order in switchTo: AFTER setActiveDaemon(t) (so persisted stores re-key
 * under the new daemon id) and BEFORE the reconnect step.
 *
 * Do NOT add global / daemon-agnostic stores here:
 *   ui-prefs, tutorial, theme, tabs, editor, overlays.
 */
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { resetAutomationsNav } from '@/features/automations/data/use-automations-nav';
import { resetAutomationsStore } from '@/features/automations/data/use-automations-store';
import { useUnreadStore } from '@/store/unread-store';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useSandboxStore } from '@/store/sandbox';
import { useSettingsStore } from '@/store/settings';
import { useSessionFilters } from '@/store/session-filters';
import { resetQuota } from '@/store/quota';
import { resetProviderCliStatuses } from '@/store/cli-update';
import { resetPortTunnels } from '@/store/port-tunnels';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { resetProjectBranches } from '@/features/chat/composer/strips/project-branches';
import { resetProjectsStore } from '@/store/projects';
import { resetSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useSetupAdvisorStore } from '@/features/setup-advisor/use-setup-advisor-store';
import { bumpSkillsRevalidation } from '@/features/skills/use-skills-revalidation';

export function resetDaemonScopedStores(): void {
  useUnreadStore.setState({ unread: new Set<string>() });

  useActiveBasesStore.setState({ bases: {}, scopeKey: null, tree: null });

  useSandboxStore.setState({
    captures: [],
    processStatuses: {},
    logsOutput: [],
    selectedConfigByScope: {},
    lastStartedProcess: null,
  });

  // settings will refetch from the new daemon on reconnect; set loading=true so
  // the UI shows a loading state rather than stale provider data.
  useSettingsStore.setState({
    providers: {},
    selectedProvider: null,
    general: structuredClone(GENERAL_DEFAULTS),
    loading: true,
  });

  useSessionFilters.setState({
    statusFilter: 'all',
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set(),
  });

  resetQuota();

  resetProviderCliStatuses();

  resetPortTunnels();

  useComposerSegments.setState({ byThread: {} });

  useDraftContent.setState({ byThread: {} });

  resetProjectBranches();
  resetSessionListLoadState();
  resetProjectsStore();
  resetBotDirectories();
  resetAutomationsStore();
  resetAutomationsNav();

  useSetupAdvisorStore.setState({
    report: null,
    reportProjectId: null,
    loading: false,
    error: null,
    copiedByProject: {},
  });

  // Bump, never zero: a nonce reset could equal a value a subscriber already
  // saw and suppress the refetch the daemon switch requires.
  bumpSkillsRevalidation();
}
