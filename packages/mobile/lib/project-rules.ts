/** What the phone's own sends carry of a shared project. Nothing personal: the phone keeps no memory or notes. */
import { fitTurnContext, NotSentError, type ContextPart } from '@qlan-ro/mainframe-client-core';
import {
  carriesContext,
  projectFollowed,
  readSharedRules,
  shortenedNote,
  type TurnTarget,
} from '@qlan-ro/mainframe-client-core/projects/turn-context';
import type { ProjectContext, TurnContext } from '@qlan-ro/mainframe-types';
import type { Server } from '../store/servers';
import { showToast } from '../store/toast';
import { useCloudAccount, type Account } from './cloud/account';
import { cloudProjectOf, readChatOn } from './worker-projects';

/** The shared project behind this one: null when there is none, undefined when Cloud can't say. */
async function sharedProject(account: Account | null, server: Server, projectId: string) {
  const [linked, projects] = await Promise.all([
    cloudProjectOf(server, projectId).catch(() => {
      throw new NotSentError('Couldn’t read this project on its worker. Reconnect and try again.');
    }),
    account?.api.projects().catch(() => undefined),
  ]);
  // The project it was first shared from keeps its id in Cloud.
  if (projects) return projects.find(({ id }) => id === (linked ?? projectId)) ?? null;
  return linked ? undefined : null;
}

/** The rules every turn in this project follows, read from Cloud now. Empty unless it is shared with this person. */
export async function projectRules(server: Server | null, projectId: string): Promise<ProjectContext> {
  const { account, restoring } = useCloudAccount.getState();
  if (!server || (!account && !restoring)) return {};
  const project = await sharedProject(account, server, projectId);
  if (useCloudAccount.getState().account !== account)
    throw new NotSentError('Your Mainframe Cloud account changed. Nothing was sent. Try again.');
  return readSharedRules(() => {
    if (useCloudAccount.getState().account !== account) return null;
    return project && account ? { account, project } : (project as null | undefined);
  });
}

const told = new Map<string, string>();

/** Says once per project what is sent only in part. */
function tellShortened(projectId: string, shortened: readonly ContextPart[]) {
  const parts = shortened.join();
  if (parts && told.get(projectId) !== parts) showToast(shortenedNote(shortened));
  told.set(projectId, parts);
}

/** For a prompt the phone writes itself: a session's first one, and what is said in voice. */
export async function turnContext(server: Server, chat: TurnTarget): Promise<TurnContext | undefined> {
  if (!carriesContext(chat)) return undefined;
  const projectId = await projectFollowed(chat, (id) => readChatOn(server, id));
  if (!projectId) return undefined;
  const { context, shortened } = fitTurnContext(await projectRules(server, projectId));
  tellShortened(projectId, shortened);
  return Object.keys(context).length ? context : undefined;
}
