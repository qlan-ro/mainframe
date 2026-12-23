import { useRecentChats } from '@/features/recent-chats/recent-chats';

/** The chats every list request keeps, however old: those opened in this run. */
export function readPersisted(): { ids: string[]; preview: string | null; zones: string[] } {
  const ids = useRecentChats.getState().ids.filter((id) => !id.startsWith('__LOCALID_'));
  return { ids, preview: null, zones: [] };
}
