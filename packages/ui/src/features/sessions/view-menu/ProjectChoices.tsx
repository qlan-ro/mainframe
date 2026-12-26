import { useId } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FadeLabel } from '@/components/ui/fade-label';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { ProjectAvatar } from '../ProjectAvatar';
import { useProjectColors } from '../sidebar/project-color';

/** Pinned projects first, as in the sidebar. */
function inSidebarOrder(projects: readonly Project[], pinned: readonly string[]): Project[] {
  const first = pinned.flatMap((id) => projects.find((p) => p.id === id) ?? []);
  return [...first, ...projects.filter((p) => !pinned.includes(p.id))];
}

function Choice({ project, shown }: { project: Project; shown: boolean }) {
  const projectColor = useProjectColors();
  const id = useId();
  const setHidden = useSidebarPrefs((s) => s.setProjectsHidden);
  return (
    <label htmlFor={id} className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-accent">
      <span aria-hidden className="flex">
        <ProjectAvatar name={project.name} color={projectColor(project.id)} size={16} />
      </span>
      <FadeLabel className="flex-1 text-body">{project.name}</FadeLabel>
      <Checkbox
        id={id}
        checked={shown}
        data-testid={`sidebar-view-project-${project.id}`}
        onCheckedChange={(on) => setHidden([project.id], on !== true)}
      />
    </label>
  );
}

export function ProjectChoices({ projects }: { projects: readonly Project[] }) {
  const hidden = useSidebarPrefs((s) => s.hiddenProjects);
  const pinned = useSidebarPrefs((s) => s.pinnedProjects);
  const setHidden = useSidebarPrefs((s) => s.setProjectsHidden);
  const ids = projects.map((p) => p.id);
  const shown = ids.filter((id) => !hidden.includes(id)).length;
  return (
    <section aria-label="Projects">
      <h3 className="px-2 pt-2 pb-1 text-meta font-medium text-muted-foreground">Projects</h3>
      <div className="max-h-56 overflow-y-auto">
        {inSidebarOrder(projects, pinned).map((project) => (
          <Choice key={project.id} project={project} shown={!hidden.includes(project.id)} />
        ))}
      </div>
      <div className="flex items-center pl-2 text-meta text-muted-foreground">
        <span aria-live="polite" className="flex-1 tabular-nums">
          {shown} of {ids.length}
        </span>
        <Button
          variant="link"
          size="xs"
          disabled={shown === ids.length}
          data-testid="sidebar-view-show-all"
          onClick={() => setHidden(ids, false)}
        >
          Show all
        </Button>
        <Button
          variant="link"
          size="xs"
          disabled={shown === 0}
          data-testid="sidebar-view-hide-all"
          onClick={() => setHidden(ids, true)}
        >
          Hide all
        </Button>
      </div>
    </section>
  );
}
