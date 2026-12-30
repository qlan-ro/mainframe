/** What cut the chat off, while it waits to go on. */
import { restartLine } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import type { Chat } from '@qlan-ro/mainframe-types';
import { RotateCwIcon } from 'lucide-react';
import { continueChat } from '@/lib/api/chats';
import { useNow } from '@/lib/use-now';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { LimitRow } from './LimitRow';
import { SignInRow } from './SignInRow';
import { StopAction, StopRow, useStopRequest } from './StopRow';

export interface StoppedChat {
  chat: Chat;
  port: number;
}

export function useStoppedChat(): StoppedChat | null {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const port = useChatExtrasSelector((extras) => extras?.port);
  return chat?.stoppedBy && port != null ? { chat, port } : null;
}

export function StoppedRow({ chat, port }: StoppedChat) {
  const stopped = chat.stoppedBy;
  if (stopped?.by === 'limit') return <LimitRow chat={chat} port={port} />;
  if (stopped?.by === 'signedOut') return <SignInRow chat={chat} port={port} />;
  if (stopped?.by === 'restart') return <RestartRow chat={chat} port={port} at={stopped.at} />;
  return null;
}

function RestartRow({ chat, port, at }: StoppedChat & { at: number }) {
  const now = useNow();
  const { busy, run } = useStopRequest();
  return (
    <StopRow testId="composer-restart" icon={RotateCwIcon} line={restartLine(at, now)}>
      <StopAction
        testId="composer-restart-continue"
        busy={busy}
        main
        onClick={() => run(continueChat(port, chat.id), 'Couldn’t continue')}
      >
        Continue
      </StopAction>
    </StopRow>
  );
}
