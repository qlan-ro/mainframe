import { mfToast } from '@/lib/toast';
import { endOpening, takeTurn } from '../sessions/navigation-turn';
import { useOpenProjectPage } from './bot-directory';
import { useProjectSettings, type SettingsTab } from './project-settings-store';

/** One page of a project's settings on the active worker. They cover the project's own page, so that opens first. */
export function useOpenSettingsHere() {
  const openPage = useOpenProjectPage();
  return async (projectId: string, tab: SettingsTab) => {
    const { projectId: shown, open } = useProjectSettings.getState();
    if (shown === projectId) return open(projectId, tab);
    const isCurrent = takeTurn();
    try {
      if (await openPage(projectId, isCurrent)) open(projectId, tab);
    } catch (error) {
      if (!isCurrent()) return;
      endOpening();
      mfToast.error('Couldn’t open project settings', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };
}
