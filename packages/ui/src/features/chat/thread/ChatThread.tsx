import { WorkspaceFind } from '../find/WorkspaceFind';
import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { MoveAwareComposer } from '../../session-moves/MoveAwareComposer';
import { useSideAwareChatId } from '@/features/side-chat/side-chat-scope';
import { useDirectBot } from '@/features/projects/bot-directory';
import { BotLookProvider, StepsBar } from '../messages/bot/bot-look';
import { TranscriptThread, type TranscriptThreadProps } from './TranscriptThread';

export function ChatThread(props: TranscriptThreadProps = {}) {
  const chatId = useSideAwareChatId();
  const bot = useDirectBot(chatId);
  return (
    <BotLookProvider chatId={chatId} name={bot?.name}>
      <TranscriptThread
        {...props}
        header={
          <>
            {props.header ?? <WorkspaceFind />}
            <StepsBar />
          </>
        }
        composer={MoveAwareComposer}
        SelectionToolbar={ChatSelectionToolbar}
      />
    </BotLookProvider>
  );
}
