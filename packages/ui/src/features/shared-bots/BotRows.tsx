import { useMemo } from 'react';
import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { FromAnotherWorker } from '../chat/links/another-worker';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import type { ThreadComposer } from '../chat/thread/thread-composer-context';
import { TranscriptThread } from '../chat/thread/TranscriptThread';
import { toAuiMessages, type StoreMessage } from '../chat/view-model/aui-bridge';
import { botMessages, type BotRun } from './bot-messages';

const ignoreNew = async () => undefined;

type Props = { name: string; threadId: string; session: BotRun | undefined; footer: ThreadComposer };

/** A shared bot's rows in the app's own transcript. */
export function BotRows({ name, threadId, session, footer }: Props) {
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
          <TranscriptThread composer={footer} />
        </FromAnotherWorker>
      </BotThreadName>
    </AssistantRuntimeProvider>
  );
}
