import { useDirectBot } from '@/features/projects/bot-directory';
import { useChatExtrasSelector } from '../runtime/chat-extras';

/** What an empty message box says to the bot that answers in this chat. An ordinary session has an agent without a name. */
export function useRecipientAsk(): string | undefined {
  const bot = useDirectBot(useChatExtrasSelector((extras) => extras?.state.chatConfig?.id));
  return bot && `Message ${bot.name}`;
}
