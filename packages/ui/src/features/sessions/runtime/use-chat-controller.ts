/**
 * Render-time lookup of a chat's registry controller.
 *
 * The registry can swap the controller behind an id while its holder stays
 * mounted: offload release disposes it, `adopt` replaces a stale one under
 * the remote id, `disposeAll` clears the lot. Re-asking the registry on every
 * render picks the live (or a recreated) controller up on the holder's next
 * render. The React Compiler would cache the lookup per (chatId, port) and
 * keep handing out the disposed instance, so this hook opts out of it.
 */
import { createContext, useContext } from 'react';
import type { AcpChatController } from '../../chat/controller/acp-chat-controller';
import { chatControllerRegistry } from './chat-controller-registry';

/** The controller of a page that shows one chat and keeps it itself: the phone's transcript. */
export const PageController = createContext<AcpChatController | null>(null);

export function useChatController(chatId: string, port: number, remoteId?: string): AcpChatController {
  'use no memo'; // the registry is mutable; a cached lookup outlives a dispose
  const page = useContext(PageController);
  if (page?.getState().chatId === chatId) return page;
  return chatControllerRegistry.getOrCreate(chatId, port, remoteId);
}
