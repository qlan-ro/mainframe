import { useMemo, type ReactNode } from 'react';
import type { ConsultDraft, FileReference } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { BotMentionProvider, ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { emitUserSent } from '@/features/chat/controller/user-sent';
import { BotExchangesProvider } from '@/features/chat/messages/BotExchanges';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { useBotDirectory } from '../bot-directory';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { isMacBuild } from '../placement/mac-build';
import { sendRemoteConsult } from '../placement/remote-consult';
import { useMacBuild } from '../placement/use-mac-build';
import { BotExchange } from './BotExchange';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import { inOrder, recordAnchor, useExchangeAnchors } from './exchange-anchors';
import { HandoffProposals } from './HandoffProposals';
import { useAskingSession } from './use-asking-session';
import { remoteMentionId, useConsults, useRemoteSpecialists } from './use-home-consults';
import { useLocalConsult } from './use-local-consult';
import { useSharedConsults } from './use-shared-consults';

const NOTE = 'Only your question goes to the bot. This session’s agent sees neither it nor the answer.';

function Unavailable({ failed, workers, retry }: { failed: boolean; workers: string[]; retry: () => void }) {
  return (
    <>
      {failed && (
        <Button data-testid="consult-reload" variant="ghost" size="sm" onClick={retry}>
          Couldn’t load bot answers. Try again
        </Button>
      )}
      {workers.length > 0 && (
        <Button data-testid="remote-consult-reload" variant="ghost" size="sm" onClick={retry}>
          Answers on {workers.join(', ')} are unavailable. Try again
        </Button>
      )}
    </>
  );
}

function useBots({ projectId, chatId }: HomeRef) {
  const { data } = useBotDirectory(projectId || undefined);
  return useMemo(() => {
    const all = data?.bots ?? [];
    const coordinator = all.find((b) => b.coordinator);
    const own = all.filter((b) => !b.coordinator && !b.removedAt && b.chatId !== chatId);
    return { all, own, coordinator, isHome: !!coordinator && coordinator.chatId === chatId };
  }, [data, chatId]);
}

/** The session's exchanges with bots, as its transcript takes them. */
function useExchanges(home: HomeRef, newestFirst: ConsultRow[], tail: ReactNode) {
  const anchors = useExchangeAnchors((s) => s.bySession[homeKey(home)]);
  const exchanges = inOrder(newestFirst, anchors, consultKey).map((row) => ({
    id: consultKey(row),
    messageId: row.messageId,
    node: <BotExchange consult={row} />,
  }));
  return { exchanges, tail };
}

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
  const local = useLocalConsult({ projectId, bots: all, conversation, coordinator: coordinator?.name });
  const build = useMacBuild(threadId);

  async function consult(botId: string, question: string, attached?: ConsultDraft, file?: FileReference) {
    const placed = remote.bots.find((b) => remoteMentionId(b) === botId);
    if (placed && file) throw new ConsultRefused('A file reference goes only to a bot on this worker.');
    const { asking, messageId, sent } = await ask<ConsultRow | undefined>(question, (from, messageId) => {
      if (!placed) return local.consult(botId, { chatId: from.chatId, question, messageId, draft: attached, file });
      return !attached && isMacBuild(from, placed, question)
        ? build.send(from, placed, question)
        : sendRemoteConsult(from, placed, question, attached);
    });
    if (sent && worker === getActiveDaemon()) showRow(sent, asking, messageId);
  }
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
    />
  );
  const transcript = useExchanges(
    home,
    [...consults.history, ...shared.history],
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
      note={NOTE}
      onConsult={consult}
      onSharedConsult={consultShared}
      fileReferences
      loadDrafts={draft ? undefined : local.loadDrafts}
      choice={build.panel}
      cancelReview={build.cancel}
      sending={build.sending}
    >
      <BotExchangesProvider value={transcript}>{children}</BotExchangesProvider>
    </BotMentionProvider>
  );
}
