import { useEffect } from 'react';
import { useFollowedShare } from '../features/branch-view/navigation';
import { setOnScreen } from '../features/cloud/project-poll';
import { boundProject, useSharedWork } from '../features/cloud/workspace';
import { useProjectSettings } from '../features/projects/project-settings-store';
import { useOpenBot } from '../features/shared-bots/api';

/** Tells the Cloud loops which shared projects the person is looking at. It reads the others less often. */
export function useOnScreenProjects(activeProjectId: string | undefined): void {
  const settings = useProjectSettings((s) => s.projectId);
  const followed = useFollowedShare((s) => s.followed?.localId);
  const bot = useOpenBot((s) => s.open?.localId);
  const work = useSharedWork();
  const shown = [activeProjectId, settings, followed, bot];
  const ids = (work?.snapshot?.projects ?? []).flatMap((project) =>
    shown.includes(boundProject(work!.account, project) ?? '') ? [project.id] : [],
  );
  const listed = JSON.stringify(ids);
  useEffect(() => setOnScreen(JSON.parse(listed) as string[]), [listed]);
}
