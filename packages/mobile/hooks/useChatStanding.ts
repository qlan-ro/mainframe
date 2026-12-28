import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { readChatStanding, type ChatStanding } from '../lib/chat-standing';
import { useServersStore } from '../store/servers';
import { useChatOffer } from './useChatOffer';

const NONE: ChatStanding = {};

function missingFolder(chat: Chat): string | undefined {
  if (!chat.directoryMissing) return undefined;
  const folder = chat.missingDirectoryPath ? ` (${chat.missingDirectoryPath})` : '';
  return `This session’s folder is missing on its worker${folder}. Repair the session in Mainframe on your computer.`;
}

function missingInputs({ missingInputFolders: missing = [] }: Chat): string | undefined {
  if (missing.length === 0) return undefined;
  return `This session can’t take a message until these folders are back on its worker: ${missing.join(', ')}.`;
}

/** Read when the chat opens, each time its turn ends, and when the phone or its worker comes back. */
export function useChatStanding(chat: Chat | undefined) {
  const [standing, setStanding] = useState(NONE);
  const [resumed, resume] = useState(0);
  const connected = useServersStore((s) => s.activeId !== null && s.status[s.activeId] === 'connected');
  const { id, projectId } = chat ?? {};
  const inProject = chat !== undefined && !chat.noProject && !chat.temporary;
  const ready = connected && inProject && chat.displayStatus !== 'working';
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && resume((n) => n + 1));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!id || !projectId || !ready) return;
    const controller = new AbortController();
    readChatStanding({ id, projectId }, setStanding, controller.signal);
    return () => controller.abort();
  }, [id, projectId, ready, resumed]);
  const offer = useChatOffer(ready ? id : undefined, resumed);
  return {
    readOnly: standing.readOnly ?? (offer?.resting ? offer.note : undefined) ?? (chat && missingFolder(chat)),
    shared: !!standing.readers,
    notice: (chat && missingInputs(chat)) ?? standing.readers,
    bots: standing.bots,
    offer: standing.readOnly ? undefined : offer,
  };
}
