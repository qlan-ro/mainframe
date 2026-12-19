import { ProjectTree, ProjectActions } from '../projects/ProjectTree';
import type { Project, SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { SidebarMenu } from '@/components/ui/sidebar';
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

  // The first group header's controls; hidden until hover or keyboard focus.
  const actions = (
    <>
      <SessionsFilterMenu inUse={tagNames} synthetic={syntheticTags} registry={registry} />
      <SessionSortMenu mode={sortMode} onChange={setSortMode} />
      <SessionsMoreMenu />
      {projects && <ProjectActions />}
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
