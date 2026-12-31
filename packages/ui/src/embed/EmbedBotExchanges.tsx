/** What the person asked this project's bots, and what its coordinator proposes, in the phone's transcript. */
import { useEffect, type ReactNode } from 'react';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { BotExchangesProvider } from '@/features/chat/messages/BotExchanges';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useAssistantAutomations } from '@/features/assistant-automations/proposals';
import { refreshBots } from '@/features/projects/bot-directory';
import { consultKey, type ConsultRow } from '@/features/projects/consults/ConsultReceipt';
import { recordAnchor } from '@/features/projects/consults/exchange-anchors';
import { HandoffProposals } from '@/features/projects/consults/HandoffProposals';
import { Unavailable, useBots, useExchanges } from '@/features/projects/consults/session-exchanges';
import { lastMessageId } from '@/features/projects/consults/use-asking-session';
import { useConsults } from '@/features/projects/consults/use-home-consults';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

type Controller = Pick<AcpChatController, 'getState'>;

export function EmbedBotExchanges({ controller, children }: { controller: Controller; children: ReactNode }) {
  const port = useDaemonPort();
  const { chatId } = controller.getState();
  const projectId = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    return chat && !chat.noProject && !chat.temporary ? chat.projectId : '';
  });
  const home = { workerId: getActiveDaemon().id, projectId, chatId };
  // The page outlives a chat, and bots may have changed on another device since it last read them.
  useEffect(() => {
    if (projectId) void refreshBots(port, projectId);
  }, [port, projectId, chatId]);
  const { own, coordinator, isHome } = useBots(home);
  const consults = useConsults(port, home, { off: !projectId || (!isHome && own.length === 0), isHome });
  // The personal assistant's conversation is in no project.
  const quietRuns = useAssistantAutomations(chatId, isHome || !projectId);
  const lastMessage = () => lastMessageId(controller.getState().messages);
  function started(row: ConsultRow) {
    const messageId = row.messageId ?? lastMessage();
    recordAnchor(home, consultKey(row), messageId);
    consults.add({ ...row, messageId }, home);
  }
  const transcript = useExchanges(
    home,
    consults.history,
    quietRuns,
    <>
      {isHome && (
        <HandoffProposals
          port={port}
          home={home}
          coordinator={coordinator?.name ?? ''}
          started={started}
          lastMessageId={lastMessage}
        />
      )}
      <Unavailable failed={consults.failed} workers={consults.unavailable} retry={consults.retry} />
    </>,
  );
  return <BotExchangesProvider value={transcript}>{children}</BotExchangesProvider>;
}
