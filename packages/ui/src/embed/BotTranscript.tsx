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
import { BotRequest } from '@/features/shared-bots/BotRequest';
import { BotStopped } from '@/features/shared-bots/BotStopped';
import type { BotRun } from '@/features/shared-bots/bot-messages';
import { NativeActions } from './NativeActions';
import { post } from './native-bridge';

/** A link's tunnel asks for the worker's port. The page has no worker here, and its policy lets it reach none. */
const NO_PORT = 0;

/** Keeps the look of a bot's chat while nothing waits. */
const NOTHING = <></>;

const Shown = createContext<BotRun | undefined>(undefined);

function BotFooter() {
  return <BotStopped session={useContext(Shown)} />;
}

const quote = (text: string) => post({ type: 'quote', chatId: EMBED_BOT_CHAT, text });

type Waiting = NonNullable<z.output<typeof embedBotChat>['request']>;

function Request({ waiting }: { waiting: Waiting }) {
  const known = 'note' in waiting ? undefined : waiting.input;
  // The app reads the details; until it has them the card says that it loads.
  const review = useMemo(
    () => () =>
      known
        ? Promise.resolve(known)
        : known === null
          ? Promise.reject(new Error('No answer'))
          : new Promise<never>(() => {}),
    [known],
  );
  if ('note' in waiting)
    return (
      <p role="status" data-testid="shared-bot-waiting" className="mt-1.5 text-body text-muted-foreground">
        {waiting.note}
      </p>
    );
  const { id, toolName, attempt } = waiting;
  const answer = (choice: 'allow' | 'deny' | 'reload') => post({ type: 'bot-answer', id, answer: choice });
  return (
    <BotRequest
      key={`${id}:${attempt}`}
      ask={{ id, toolName }}
      review={review}
      reload={() => answer('reload')}
      decide={async (_, decision) => answer(decision)}
    />
  );
}

export function BotTranscript({ chat }: { chat: z.output<typeof embedBotChat> }) {
  const { name, id, running, rows, request } = chat;
  const session = useMemo(() => ({ id, running, rows }), [id, running, rows]);
  return (
    <ActiveDaemonProvider>
      <DaemonPortProvider port={NO_PORT}>
        <TooltipProvider>
          <NativeActions chatId={EMBED_BOT_CHAT}>
            <TranscriptQuoteContext.Provider value={quote}>
              <Shown.Provider value={session}>
                <BotRows
                  name={name}
                  threadId={id}
                  session={session}
                  footer={BotFooter}
                  request={request ? <Request waiting={request} /> : NOTHING}
                />
              </Shown.Provider>
            </TranscriptQuoteContext.Provider>
          </NativeActions>
          <Toaster position="bottom-center" />
        </TooltipProvider>
      </DaemonPortProvider>
    </ActiveDaemonProvider>
  );
}
