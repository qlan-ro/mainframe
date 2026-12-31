import { useMemo, type ReactNode } from 'react';
import {
  BotMentionProvider,
  ConsultRefused,
  type BotMentionProviderProps,
} from '@/features/chat/composer/bot-mentions';
import { emitUserSent } from '@/features/chat/controller/user-sent';
import { BotExchangesProvider } from '@/features/chat/messages/BotExchanges';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAssistantAutomations } from '@/features/assistant-automations/proposals';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { isMacBuild } from '../placement/mac-build';
import { sendRemoteConsult } from '../placement/remote-consult';
import { useMacBuild } from '../placement/use-mac-build';
import { BotNote } from './BotNote';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import { recordAnchor } from './exchange-anchors';
import { HandoffProposals } from './HandoffProposals';
import { Unavailable, useBots, useExchanges } from './session-exchanges';
import { useAskingSession } from './use-asking-session';
import { remoteMentionId, useConsults, useRemoteSpecialists, withFaces } from './use-home-consults';
import { useLocalConsult } from './use-local-consult';
import { useSharedConsults } from './use-shared-consults';

type Session = ReturnType<typeof useAskingSession>;

/** Sends a question from the session, which a draft becomes first, and puts the exchange in its transcript. */
function useAsk(home: HomeRef, session: Session, add: (row: ConsultRow, asking: HomeRef) => void) {
  function show(exchange: string, asking: HomeRef, messageId?: string) {
    recordAnchor(asking, exchange, messageId);
    emitUserSent([session.threadId ?? asking.chatId, asking.chatId]);
  }
  function showRow(row: ConsultRow, asking: HomeRef, messageId: string | undefined) {
    const placed = { ...row, messageId: row.messageId ?? messageId };
    show(consultKey(placed), asking, placed.messageId);
    add(placed, asking);
  }
  async function ask<T>(question: string, send: (from: HomeRef, messageId?: string) => Promise<T>) {
    const messageId = session.lastMessageId();
    const asking = { ...home, chatId: await session.open(question) };
    return { asking, messageId, sent: await send(asking, messageId) };
  }
  return { ask, show, showRow, started: (row: ConsultRow) => showRow(row, home, session.lastMessageId()) };
}

/** Lets a session ask the project's bots, and shows what it asked in its transcript. */
export function ConsultScope({ conversation, children }: { conversation: string; children: ReactNode }) {
  const worker = getActiveDaemon();
  const port = useDaemonPort();
  const session = useAskingSession(conversation);
  const { threadId, projectId = '', draft } = session;
  const home = { workerId: worker.id, projectId, chatId: conversation };
  const { all, own, coordinator, isHome } = useBots(home);
  const remote = useRemoteSpecialists(home);
  const shared = useSharedConsults(home);
  const mentions = useMemo(
    () => [...own, ...remote.mentions, ...shared.mentions],
    [own, remote.mentions, shared.mentions],
  );
  const off = !projectId || (!isHome && mentions.length === 0);
  const consults = useConsults(port, home, { off: off || draft, isHome });
  const { ask, show, showRow, started } = useAsk(home, session, consults.add);
  // The personal assistant's conversation is in no project.
  useAssistantAutomations(conversation, !draft && (isHome || !projectId));
  const local = useLocalConsult({ projectId, bots: all, conversation });
  const build = useMacBuild(threadId);

  const consult: BotMentionProviderProps['onConsult'] = async (botId, question, attached, file, attachments) => {
    const placed = remote.bots.find((b) => remoteMentionId(b) === botId);
    if (placed && file) throw new ConsultRefused('A file reference goes only to a bot on this worker.');
    const { asking, messageId, sent } = await ask<ConsultRow | undefined>(question, (from, messageId) => {
      if (!placed)
        return local.consult(botId, { chatId: from.chatId, question, messageId, draft: attached, file, attachments });
      return !attached && isMacBuild(from, placed, question)
        ? build.send(from, placed, question)
        : sendRemoteConsult(from, placed, question, attached);
    });
    if (sent && worker === getActiveDaemon()) showRow(sent, asking, messageId);
  };
  async function consultShared(botId: string, question: string) {
    const { asking, messageId, sent } = await ask(question, (from) => shared.send(from, botId, question));
    if (sent) show(sent, asking, messageId);
  }
  const proposals = isHome && (
    <HandoffProposals
      key={homeKey(home)}
      port={port}
      home={home}
      coordinator={coordinator?.name ?? ''}
      started={started}
      lastMessageId={session.lastMessageId}
    />
  );
  const transcript = useExchanges(
    home,
    [...withFaces(consults.history, all, remote.bots), ...shared.history],
    <>
      {proposals}
      <Unavailable failed={consults.failed} workers={consults.unavailable} retry={consults.retry} />
    </>,
  );
  return (
    <BotMentionProvider
      bots={mentions}
      scope={{ workerId: worker.id, projectId }}
      off={off}
      threadId={threadId}
      note={(bot) => <BotNote bot={bot} home={home} isHome={isHome} />}
      onConsult={consult}
      onSharedConsult={consultShared}
      takesContent
      loadDrafts={draft ? undefined : local.loadDrafts}
      choice={build.panel}
      cancelReview={build.cancel}
      sending={build.sending}
    >
      <BotExchangesProvider value={transcript}>{children}</BotExchangesProvider>
    </BotMentionProvider>
  );
}
