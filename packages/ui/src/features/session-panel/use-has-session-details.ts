import { useDirectBot } from '@/features/projects/bot-directory';

/** Home and a project's page show their own overview, so their coordinator chats have no details panel. */
export function useHasSessionDetails(chatId: string | undefined): boolean {
  return !useDirectBot(chatId)?.coordinator;
}
