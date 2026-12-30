import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { startLaunchConfig, stopLaunchConfig } from '@/lib/api/launch';
import { errorMessage } from '@/lib/error-message';
import { failureNotice } from '@/lib/failure-notice';
import { mfToast } from '@/lib/toast';

/**
 * Starts and restarts one launch from its own tab. Calls carry the chat, or the folder picked before
 * there is one: that folder's launch.json has the configuration.
 */
export function useLaunchProcess(config: string | undefined, project?: string) {
  const port = useDaemonPort();
  const { projectId: active, chatId, draftFolder } = useActiveIdentity();
  const projectId = project ?? active;
  const scope = folderScope(chatId, draftFolder);

  async function run(verb: 'start' | 'restart') {
    if (!config) return;
    if (!projectId) {
      mfToast.error(`Couldn’t ${verb} the server`, { description: 'Choose a project first.' });
      return;
    }
    const failed = failureNotice('launch', projectId, scope, config);
    try {
      if (verb === 'restart') await stopLaunchConfig(port, projectId, config, scope);
      await startLaunchConfig(port, projectId, config, scope);
      failed.clear();
    } catch (error) {
      console.warn(`[launch] ${verb} failed`, error);
      mfToast.error(`Failed to ${verb} "${config}": ${errorMessage(error)}`, { id: failed.id });
    }
  }
  return { start: () => run('start'), restart: () => run('restart') };
}
