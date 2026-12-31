import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { getProjectBots } from './api';

/** The person's bots without a project. A project worker has none, and refuses. */
const withoutProject = () =>
  getProjectBots(NO_PROJECT).then(
    ({ bots }) => bots.filter((bot) => !bot.coordinator),
    () => [],
  );

/** The bots a chat can ask: its project's, then those without a project. */
export async function readAskableBots(projectId: string): Promise<BotDirectory> {
  if (projectId === NO_PROJECT) return getProjectBots(NO_PROJECT);
  const [own, guests] = await Promise.all([getProjectBots(projectId), withoutProject()]);
  return { ...own, bots: [...own.bots, ...guests] };
}
