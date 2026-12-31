import type { BotFace } from '@qlan-ro/mainframe-types';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useShownProjects } from '@/features/sessions/sidebar/use-shown-projects';
import { useProjects } from '@/features/sessions/use-projects';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useChatTitle } from '@/features/chat/orchestration/use-session-items';

export interface ConversationTitle {
  kind: 'bot' | 'session';
  name: string;
  /** Of a bot whose name isn't a menu of its own. */
  face?: BotFace;
  /** Shown before the name. */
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

  if (bot?.coordinator && noProject) return { kind: 'bot', name: bot.name, projectName: 'Home', chatId };
  if (bot && noProject) return { kind: 'bot', name: bot.name, projectName: 'No project', chatId };
  if (bot) return { kind: 'bot', name: bot.name, projectName, ...place };
  return { kind: 'session', name: title ?? (chatId ? 'Untitled session' : 'New session'), projectName, ...place };
}
