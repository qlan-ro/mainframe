import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useShownProjects } from '@/features/sessions/sidebar/use-shown-projects';
import { useProjects } from '@/features/sessions/use-projects';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useChatTitle } from '@/features/chat/orchestration/use-session-items';

export interface ConversationTitle {
  kind: 'home' | 'project' | 'bot' | 'session';
  name: string;
  /** Shown before the name, unless the name is the project's own. */
  projectName?: string;
  projectId?: string;
  chatId?: string;
}

export function useConversationTitle(): ConversationTitle {
  const { chatId, projectId, noProject } = useActiveIdentity();
  const projects = useShownProjects(useProjects().projects);
  const bot = useDirectBot(chatId);
  const title = useChatTitle(chatId ?? '');
  const projectName = projects.find((project) => project.id === projectId)?.name;
  const place = { projectId, chatId };

  if (bot?.coordinator && noProject) return { kind: 'home', name: 'Home', chatId };
  if (bot?.coordinator && projectName) return { kind: 'project', name: projectName, ...place };
  if (bot) return { kind: 'bot', name: bot.name, projectName, ...place };
  return { kind: 'session', name: title ?? (chatId ? 'Untitled session' : 'New session'), projectName, ...place };
}
