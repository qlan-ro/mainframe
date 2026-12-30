import { useMemo, type ReactNode } from 'react';
import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { FromAnotherWorker } from '../chat/links/another-worker';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { BotLookProvider, StepsBar } from '../chat/messages/bot/bot-look';
import type { ThreadComposer } from '../chat/thread/thread-composer-context';
import { TranscriptThread } from '../chat/thread/TranscriptThread';
import { toAuiMessages, type StoreMessage } from '../chat/view-model/aui-bridge';
import { botMessages, type BotRun } from './bot-messages';

const ignoreNew = async () => undefined;

type Props = {
  name: string;
  threadId: string;
  session: BotRun | undefined;
  footer: ThreadComposer;

  /** Questions and answers only, with what waits on the reader as the last card. The phone leaves it out. */
  request?: ReactNode;
};

/** A shared bot's rows in the app's own transcript. */
export function BotRows({ name, threadId, session, footer, request }: Props) {
  const messages = useMemo(() => (session ? toAuiMessages(botMessages(session)) : []), [session]);
  const runtime = useExternalStoreRuntime<StoreMessage>({
    messages,
    isRunning: Boolean(session?.running),
    onNew: ignoreNew,
    adapters: { threadList: { threadId } },
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <BotThreadName value={name}>
        <FromAnotherWorker value={true}>
          <BotLookProvider chatId={request ? threadId : undefined} name={name} request={request}>
            <TranscriptThread header={<StepsBar />} composer={footer} />
          </BotLookProvider>
        </FromAnotherWorker>
      </BotThreadName>
    </AssistantRuntimeProvider>
  );
}
