import { useMemo } from 'react';
import { EyeIcon } from 'lucide-react';
import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { TranscriptQuoteContext } from '../chat/messages/use-quote-message';
import { TranscriptThread } from '../chat/thread/TranscriptThread';
import { toAuiMessages, type StoreMessage } from '../chat/view-model/aui-bridge';
import { StopButton, StopShortcut } from '../chat/composer/send/StopButton';
import { BotComposer } from './BotComposer';
import { TraceLine, TraceTitle } from '@/components/ui/trace';
import { botMessages, stoppedWithoutSteps } from './bot-messages';
import { BotRequest } from './BotRequest';
import { quoteInDraft } from './drafts';
import { useBotStop } from './use-bot-stop';
import { SharedBotChatProvider, useSharedBotChat, type SharedBotChat } from './shared-bot-chat';

/** Instead of the message box, in a chat the reader can't write in. */
function ReadAlong() {
  const { bot, session, mine, starter, stop, ask } = useSharedBotChat();
  const run = useBotStop(mine && Boolean(session?.running), stop);
  const asked = mine
    ? `You asked ${bot.name} this from a session.`
    : `${starter}’s chat with ${bot.name}. You can read along.`;
  return (
    <div
      data-testid="shared-bot-readonly"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] bg-card py-2.5 pr-2.5 pl-4 text-body shadow-card"
    >
      <EyeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-40 flex-1 wrap-anywhere">
        {bot.removedAt ? `The project owner removed ${bot.name}. You can still read this conversation.` : asked}
      </p>
      {!bot.removedAt && (
        <Button size="sm" data-testid="shared-bot-ask" className="max-w-full" onClick={ask}>
          <span className="truncate">Ask {bot.name}</span>
        </Button>
      )}
      {run.running && (
        <>
          <StopShortcut stop={run} />
          <StopButton stop={run} testId="shared-bot-stop" />
        </>
      )}
    </div>
  );
}

/** What the run waits for, above the message box. */
function Waiting() {
  const { session, mine, starter, review, decide } = useSharedBotChat();
  if (!session?.waiting && !session?.permission) return null;
  if (mine && session.permission)
    return <BotRequest key={session.permission.id} ask={session.permission} review={review} decide={decide} />;
  return (
    <p role="status" className="mb-2 text-meta text-muted-foreground" data-testid="shared-bot-waiting">
      {mine
        ? 'The bot is waiting for an answer that can’t be given here. You can stop the run.'
        : `Waiting for ${starter} to answer a request from the bot.`}
    </p>
  );
}

function SharedBotFooter() {
  const { bot, session, mine, readers, draft, voice, send, stop } = useSharedBotChat();
  const writable = !bot.removedAt && (!session || (session.kind === 'direct' && mine));
  return (
    <>
      {session && stoppedWithoutSteps(session) && (
        <TraceLine status="stopped" statusLabel="" data-testid="shared-bot-stopped">
          <TraceTitle>Stopped</TraceTitle>
        </TraceLine>
      )}
      <Waiting />
      <div className="min-h-0 overflow-y-auto">
        {writable ? (
          <BotComposer
            draft={draft}
            botName={bot.name}
            readers={readers}
            busy={Boolean(session?.running)}
            send={send}
            stop={stop}
            voice={voice}
          />
        ) : (
          <ReadAlong />
        )}
      </div>
    </>
  );
}

const ignoreNew = async () => undefined;

/** A shared bot's conversation in the app's own transcript, over the rows its worker sends. */
export function SharedBotThread({ chat }: { chat: SharedBotChat }) {
  const { bot, session, draft, ask } = chat;
  const messages = useMemo(() => (session ? toAuiMessages(botMessages(session)) : []), [session]);
  const threadId = session?.id ?? `shared-bot:${bot.id}`;
  const runtime = useExternalStoreRuntime<StoreMessage>({
    messages,
    isRunning: Boolean(session?.running),
    onNew: ignoreNew,
    adapters: { threadList: { threadId } },
  });
  // A quote goes to the reader's own message box, which another member's chat doesn't show.
  const quote = (text: string) => {
    quoteInDraft(draft, text);
    if (session && (!chat.mine || session.kind !== 'direct')) ask();
  };
  return (
    <SharedBotChatProvider value={chat}>
      <AssistantRuntimeProvider runtime={runtime}>
        <BotThreadName value={bot.name}>
          <TranscriptQuoteContext.Provider value={quote}>
            <TranscriptThread composer={SharedBotFooter} />
          </TranscriptQuoteContext.Provider>
        </BotThreadName>
      </AssistantRuntimeProvider>
    </SharedBotChatProvider>
  );
}
