import { useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { ProjectTree, ProjectActions } from '../projects/ProjectTree';
import { CreateProjectDialog } from '../projects/CreateProjectDialog';
import type { Project, SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { FadeLabel } from '@/components/ui/fade-label';
import { useProjectsStore } from '@/store/projects';
import type { TagRegistry } from '@/features/sessions/tags/use-tag-registry';
import { SidebarJumpSection } from '../shared/SidebarJumpSection';
import type { SessionGroupResult } from '@/features/sessions/view-model/group-sessions';
import type { DraftRowState } from '@/features/sessions/sidebar/use-draft-row';
import { useSessionFilters } from '@/store/session-filters';
import { DraftSessionRow } from './DraftSessionRow';
import { SessionList } from './SessionList';
import { SessionSortMenu } from './SessionSortMenu';
import { SessionsMoreMenu } from './SessionsMoreMenu';
import { SessionsFilterMenu } from './SessionsFilterMenu';

interface SessionsSectionProps {
  projects?: readonly Project[];
  groups: SessionGroupResult[];
  /** Project id → name, for the row letters, hover cards and the draft row. */
  projectNames: Record<string, string>;
  draft: DraftRowState;
  /** True when any filter narrows the list — changes the empty copy. */
  hasFilters: boolean;
  /** Tag names in use / synthetic kinds present — what the filter menu offers. */
  tagNames: string[];
  syntheticTags: (typeof SYNTHETIC_TAGS)[number][];
  registry: TagRegistry;
}

export function SessionsSection({
  groups,
  projects,
  projectNames,
  draft,
  hasFilters,
  tagNames,
  syntheticTags,
  registry,
}: SessionsSectionProps) {
  const sortMode = useSessionFilters((s) => s.sortMode);
  const setSortMode = useSessionFilters((s) => s.setSortMode);
  const listed = useProjectsStore((s) => s.listed);
  const [creating, setCreating] = useState(false);
  const create = () => setCreating(true);

  // The session controls reveal on hover or focus; the project controls never hide.
  const actions = (
    <>
      <SessionsFilterMenu inUse={tagNames} synthetic={syntheticTags} registry={registry} />
      <SessionSortMenu mode={sortMode} onChange={setSortMode} />
      <SessionsMoreMenu />
      {projects && <ProjectActions create={create} />}
    </>
  );

  return (
    <SidebarJumpSection
      label={projects ? 'Projects' : (groups[0]?.label ?? 'Sessions')}
      testId="sessions-section"
      sticky="top-0"
      actions={actions}
    >
      <>
        {creating && <CreateProjectDialog close={() => setCreating(false)} />}
        {projects?.length === 0 && listed && <FirstProjectRow create={create} />}
        {draft.visible && draft.model != null && (
          <SidebarMenu>
            <DraftSessionRow
              projectId={draft.model.projectId}
              projectName={
                draft.model.projectId != null
                  ? (projectNames[draft.model.projectId] ?? draft.model.projectId)
                  : 'No project'
              }
              selected={draft.selected}
              onSelect={draft.onSelect}
              onDiscard={draft.onDiscard}
            />
          </SidebarMenu>
        )}

        {projects?.length ? (
          <ProjectTree groups={groups} projects={projects} colorOf={registry.colorOf} />
        ) : (
          <SessionList groups={groups} projectNames={projectNames} colorOf={registry.colorOf} hasFilters={hasFilters} />
        )}
      </>
    </SidebarJumpSection>
  );
}

function FirstProjectRow({ create }: { create: () => void }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton className="gap-2.5 pr-1.5 text-body" data-testid="project-create-first" onClick={create}>
          <FolderPlus className="text-ink-secondary" />
          <FadeLabel className="flex-1">Create your first project</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
