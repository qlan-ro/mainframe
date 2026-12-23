/**
 * AdvisorSidebarList — the sidebar's Setup Advisor view (the nav rail's
 * fourth list, D8). Header: "Setup Advisor" + the one project it
 * analyzes. Rows: the two
 * sections that drive the body (Recommendations, Skills) — the old header's
 * `SectionSwitcher` Tabs, restyled to sidebar rows like Settings' categories.
 */
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SidebarHeader } from '@/components/ui/sidebar';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { useAdvisorProject } from './use-advisor-project';
import { useSetupAdvisor, type AdvisorSection } from './use-setup-advisor';

const SECTIONS: readonly { id: AdvisorSection; label: string }[] = [
  { id: 'recommendations', label: 'Recommendations' },
  { id: 'skills', label: 'Skills' },
];

function ProjectSelect() {
  const { projects, projectId } = useAdvisorProject();
  const setProject = useSetupAdvisor((s) => s.setProject);
  if (projects.length < 2) return null;
  return (
    <Select value={projectId ?? ''} onValueChange={setProject}>
      <SelectTrigger size="sm" className="w-full" aria-label="Project" data-testid="setup-advisor-project">
        <SelectValue placeholder="Pick a project" />
      </SelectTrigger>
      <SelectContent>
        {projects.map((project) => (
          <SelectItem key={project.id} value={project.id} data-testid={`setup-advisor-project-${project.id}`}>
            {project.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AdvisorSidebarList() {
  const section = useSetupAdvisor((s) => s.section);
  const setSection = useSetupAdvisor((s) => s.setSection);

  return (
    <>
      <SidebarHeader className="gap-3">
        <div className="flex h-9 items-center pl-1">
          <span className="text-base font-semibold">Setup Advisor</span>
        </div>
        <ProjectSelect />
      </SidebarHeader>
      <SidebarScrollRegion>
        <div className="flex flex-col gap-0.5 px-2">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              data-testid={`setup-advisor-sidebar-section-${s.id}`}
              onClick={() => setSection(s.id)}
              className={cn(
                'flex h-7 w-full items-center rounded-md px-2 text-left text-sm transition-colors',
                section === s.id
                  ? 'bg-sidebar-selection font-semibold text-foreground'
                  : 'text-muted-foreground hover:bg-sidebar-accent hover:text-foreground',
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </SidebarScrollRegion>
    </>
  );
}
