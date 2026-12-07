import { createContext } from 'react';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

export const DelegatedGateSessions = createContext<{
  chatId: string;
  items: readonly SessionItem[];
} | null>(null);
