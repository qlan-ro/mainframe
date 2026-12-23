import { useDirectBot } from '@/features/projects/bot-directory';
import { useShownProjects } from '@/features/sessions/sidebar/use-shown-projects';
import { useProjectsStore } from '@/store/projects';
import { useChatExtrasSelector } from '../runtime/chat-extras';

export interface Recipient {
  name: string;
  /** What an empty message box says. */
  ask: string;
  /** Who this is, while the chat is still empty. */
  about?: string;
}

/** The bot that answers in this chat. An ordinary session has an agent without a name. */
export function useRecipient(): Recipient | undefined {
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.id);
  const projectId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.projectId);
  const home = useChatExtrasSelector((extras) => extras?.state.chatConfig?.noProject);
  const bot = useDirectBot(chatId);
  const project = useShownProjects(useProjectsStore((s) => s.projects)).find(({ id }) => id === projectId)?.name;
  if (!bot) return undefined;
  const { name, coordinator } = bot;
  if (!coordinator) return { name, ask: `Message ${name}` };
  if (home)
    return {
      name,
      ask: 'Ask your assistant',
      about: 'Your personal assistant. Ask it to plan your day or check on a project.',
    };
  if (!project) return { name, ask: `Ask ${name}` };
  return {
    name,
    ask: `Ask ${name} about ${project}`,
    about: `${name} coordinates ${project}. This conversation is private to you.`,
  };
}
