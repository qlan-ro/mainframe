/**
 * SidebarScopeStrip — the project scope strip wired once, so Chats, Tasks,
 * Automations and the Setup Advisor all render the IDENTICAL control (same
 * store, same handlers) in the same header position (D7). Settings has no
 * project scope and does not mount this. Projects are ordered most recently
 * used first, by their latest session activity. Its "+" opens the name-first
 * CreateProjectDialog, or hands off to `onAddProject` when a host must own it.
 */
import { useCallback, useMemo, useState } from 'react';
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog';
import { useThreadItems } from './runtime/use-thread-items';
import { useSessionFilters } from '@/store/session-filters';
import { projectChatIds, regularThreadItemsToSessionItems } from './view-model/chat-to-thread-custom';
import { sortProjectsByRecentActivity } from './view-model/project-activity';
import { useProjects } from './use-projects';
import { useRemoveProject } from './use-remove-project';
import { ScopeStrip } from './ScopeStrip';

export function SidebarScopeStrip({ onAddProject }: { onAddProject?: () => void }) {
  const filterProjectIds = useSessionFilters((s) => s.filterProjectIds);
  const toggleFilterProject = useSessionFilters((s) => s.toggleFilterProject);
  const soloFilterProject = useSessionFilters((s) => s.soloFilterProject);
  const { projects, removeProjectFromList } = useProjects();
  const [creating, setCreating] = useState(false);
  const threadItems = useThreadItems();
  const chatIdsOf = useCallback((projectId: string) => projectChatIds(threadItems, projectId), [threadItems]);
  const onRemoveProject = useRemoveProject(removeProjectFromList, chatIdsOf);
  // Project outside the selector — a fresh array inside it would loop useAuiState's Object.is.
  const recentProjects = useMemo(
    () => sortProjectsByRecentActivity(projects, regularThreadItemsToSessionItems(threadItems)),
    [projects, threadItems],
  );

  return (
    <>
      <ScopeStrip
        projects={recentProjects}
        scope={filterProjectIds}
        onToggle={toggleFilterProject}
        onSolo={soloFilterProject}
        onRemoveProject={onRemoveProject}
        onAddProject={onAddProject ?? (() => setCreating(true))}
      />
      {creating && <CreateProjectDialog close={() => setCreating(false)} />}
    </>
  );
}
