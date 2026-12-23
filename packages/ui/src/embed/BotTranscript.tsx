/** A shared bot's conversation in the phone's transcript. The phone reads it through Cloud and passes on its rows. */
import { createContext, useContext, useMemo } from 'react';
import type { z } from 'zod';
import { EMBED_BOT_CHAT, type embedBotChat } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TranscriptQuoteContext } from '@/features/chat/messages/use-quote-message';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { BotRows } from '@/features/shared-bots/BotRows';
import { BotStopped } from '@/features/shared-bots/BotStopped';
import type { BotRun } from '@/features/shared-bots/bot-messages';
import { NativeActions } from './NativeActions';
import { post } from './native-bridge';

/** A link's tunnel asks for the worker's port. The page has no worker here, and its policy lets it reach none. */
const NO_PORT = 0;

const Shown = createContext<BotRun | undefined>(undefined);

function BotFooter() {
  return <BotStopped session={useContext(Shown)} />;
}

const quote = (text: string) => post({ type: 'quote', chatId: EMBED_BOT_CHAT, text });

export function BotTranscript({ chat }: { chat: z.output<typeof embedBotChat> }) {
  const { name, id, running, rows } = chat;
  const session = useMemo(() => ({ id, running, rows }), [id, running, rows]);
  return (
    <ActiveDaemonProvider>
      <DaemonPortProvider port={NO_PORT}>
        <TooltipProvider>
          <NativeActions chatId={EMBED_BOT_CHAT}>
            <TranscriptQuoteContext.Provider value={quote}>
              <Shown.Provider value={session}>
                <BotRows name={name} threadId={id} session={session} footer={BotFooter} />
              </Shown.Provider>
            </TranscriptQuoteContext.Provider>
          </NativeActions>
          <Toaster position="bottom-center" />
        </TooltipProvider>
      </DaemonPortProvider>
    </ActiveDaemonProvider>
  );
}
