import { useSetupDraft } from './use-setup-draft';
import { useEffect } from 'react';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { ProjectPickList } from '@/features/project-scope/ProjectPickList';
import { useAdvisorProject } from './use-advisor-project';
import { useSetupAdvisor } from './use-setup-advisor';
import { useSetupAdvisorStore } from './use-setup-advisor-store';
import { SetupAdvisorSheet } from './SetupAdvisorSheet';
import { SkillsSection } from './skills/SkillsSection';

/** Module-scoped so a project with no copy history hands the sheet a stable prop. */
const EMPTY_COPIED: ReadonlySet<string> = new Set();

export function AdvisorSurface() {
  const section = useSetupAdvisor((s) => s.section);
  const setProject = useSetupAdvisor((s) => s.setProject);
  const { projects, projectId } = useAdvisorProject();
  const { adapterId } = useActiveIdentity();
  const { report, reportProjectId, loading, error, copiedByProject, load, clearForProjectSwitch, markCopied } =
    useSetupAdvisorStore();
  const openDraft = useSetupDraft();
  useEffect(() => {
    if (!projectId) return;
    clearForProjectSwitch();
    void load(projectId);
  }, [projectId, section, load, clearForProjectSwitch]);

  useEffect(() => {
    if (!projectId) return;
    const again = () => void load(projectId);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [projectId, load]);

  if (projectId == null) {
    return (
      <div
        data-testid="advisor-surface-pick"
        className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-8"
      >
        <p className="text-sm text-muted-foreground">Pick the project to analyze.</p>
        <div className="w-full max-w-sm">
          <ProjectPickList surface="advisor" projects={projects} onSelect={setProject} />
        </div>
      </div>
    );
  }

  const copiedIds = copiedByProject[projectId] ?? EMPTY_COPIED;
  const reportForProject = reportProjectId === projectId ? report : null;

  return (
    <div data-testid="advisor-surface" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {section === 'skills' ? (
        <SkillsSection
          projectId={projectId}
          adapterId={adapterId}
          suggestions={reportForProject?.recommendations}
          projectName={projects.find((p) => p.id === projectId)?.name}
        />
      ) : (
        <SetupAdvisorSheet
          report={reportForProject}
          loading={loading}
          error={error}
          copiedIds={copiedIds}
          key={projectId}
          onSetup={(prefill) => openDraft(projectId, prefill)}
          onCopy={(recId) => markCopied(projectId, recId)}
          onRetry={() => void load(projectId)}
        />
      )}
    </div>
  );
}
