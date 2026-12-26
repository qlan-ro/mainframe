/**
 * useAddProject — the add-project orchestration: pick a directory, register it
 * with the daemon, then refetch the project list and toast the outcome.
 *
 * `reloadProjects` is injected rather than pulled from a fresh `useProjects()`
 * call, for testability — `useProjects` now reads the shared `store/projects.ts`
 * store, so any caller's `reloadProjects()` updates every mounted consumer.
 * A new project is named after its folder unless a name is passed. Resolves to
 * the project's id, or nothing when none was added or found.
 */
import { useCallback } from 'react';
import { createProject } from '@/lib/api/projects';
import { mfToast } from '@/lib/toast';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useDaemonPort } from './runtime/daemon-port-context';

export function useAddProject(reloadProjects: () => Promise<void>): (name?: string) => Promise<string | undefined> {
  const port = useDaemonPort();
  const pickDirectory = useDirectoryPicker((s) => s.pickDirectory);

  return useCallback(
    async (name) => {
      const path = await pickDirectory({ mode: 'directory' });
      if (path == null) return undefined;

      try {
        const { project, alreadyExists } = await createProject(port, path, name);
        await reloadProjects();
        if (alreadyExists) {
          mfToast.info('Project already added', { description: path });
        } else {
          mfToast.success('Project added', { description: path });
        }
        return project.id;
      } catch (error) {
        console.warn('[sessions] add project failed', error);
        mfToast.error('Couldn’t add the project', {
          description: error instanceof Error ? error.message : String(error),
        });
        return undefined;
      }
    },
    [pickDirectory, port, reloadProjects],
  );
}
