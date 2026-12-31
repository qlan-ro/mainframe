import { useMemo, type ReactNode } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { coordinatorRole, placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import {
  BotMentionProvider,
  ConsultRefused,
  useBotMentions,
  type BotMention,
} from '@/features/chat/composer/bot-mentions';
import { BotExchangesProvider, useBotExchanges } from '@/features/chat/messages/BotExchanges';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectoryEntries } from '../../projects/bot-directory';
import { inOrder, useExchangeAnchors, type SentTo } from '../../projects/consults/exchange-anchors';
import { homeKey } from '../../projects/placement/consult-links';
import { useProjects } from '../../sessions/use-projects';
import { SentLine, SentNotice } from './SentLine';
import { useSendToCoordinator } from './use-send-to-coordinator';

function useCoordinators() {
  const { projects } = useProjects();
  const entries = useDirectoryEntries();
  return useMemo(
    () =>
      projects.flatMap((project) => {
        const bot = entries.get(project.id)?.data?.bots.find((b) => b.coordinator);
        return bot ? [{ project, bot }] : [];
      }),
    [projects, entries],
  );
}

/** Where each message to a coordinator was sent from, as lines in Home's transcript. */
function useSentLines(conversation: string) {
  const key = homeKey({ workerId: getActiveDaemon().id, projectId: NO_PROJECT, chatId: conversation });
  const anchors = useExchangeAnchors((s) => s.bySession[key]);
  return useMemo(() => {
    const sent = Object.entries(anchors ?? {}).flatMap(([id, { to }]) => (to ? [{ id, to }] : []));
    const rows = inOrder<{ id: string; to: SentTo; messageId?: string }>(sent, anchors, ({ id }) => id);
    const last = new Map(rows.map(({ id, to }) => [to.chatId, id]));
    const exchanges = rows.map(({ id, to, messageId }) => ({
      id,
      messageId,
      node: <SentLine to={to} latest={last.get(to.chatId) === id} />,
    }));
    return { exchanges, last: rows[rows.length - 1] };
  }, [anchors]);
}

/** In Home: a message that mentions a project's coordinator goes to that coordinator's own conversation. A bot without a
 *  project answers here, as it does in any session. */
export function CoordinatorMentions({ conversation, children }: { conversation: string; children: ReactNode }) {
  const coordinators = useCoordinators();
  const asking = useBotMentions();
  const answers = useBotExchanges();
  const sent = useSentLines(conversation);
  const shown = useMemo(() => ({ ...answers, exchanges: [...answers.exchanges, ...sent.exchanges] }), [answers, sent]);
  const leads = useMemo<BotMention[]>(
    () =>
      coordinators.map(({ project, bot }) => ({
        id: project.id,
        name: `${project.name} ${bot.name}`,
        shared: false,
        face: bot.face,
        description: coordinatorRole(bot.name),
        conversation: bot.chatId ?? undefined,
      })),
    [coordinators],
  );
  const isLead = (id: string) => leads.some((lead) => lead.id === id);
  const toLead = useSendToCoordinator(conversation, (projectId) => {
    const found = coordinators.find(({ project }) => project.id === projectId);
    return found ? placedName(found.bot.name, found.project.name) : 'the coordinator';
  });
  return (
    <BotMentionProvider
      {...asking}
      bots={[...(asking?.bots ?? []), ...leads]}
      scope={{ workerId: getActiveDaemon().id, projectId: NO_PROJECT }}
      {...toLead}
      note={(bot) => !isLead(bot.id) && asking?.note?.(bot)}
      onConsult={async (id, question, ...rest) => {
        if (isLead(id)) return toLead.onConsult(id, question, ...rest);
        if (!question.trim()) throw new ConsultRefused('Add a question for the bot.');
        await asking?.onConsult(id, question, ...rest);
      }}
      takesContent
      textOptional
      sending={asking?.sending ?? 'Sending your message…'}
    >
      <SentNotice last={sent.last} />
      <BotExchangesProvider value={shown}>{children}</BotExchangesProvider>
    </BotMentionProvider>
  );
}
