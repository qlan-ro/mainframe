/** Publishes a shared project's bot chats to the sidebar. Draws nothing. */
import { useMemo } from 'react';
import { usePublishLinkedChats } from '../sessions/sidebar/linked-chats';
import type { LinkedTreeRow } from '../projects/project-tree';
import { personName, useAudience, type Audience, type Scope } from './audience';
import { useSharedBotList } from './bots';
import { botChatTitle, openBotChat, usePublishListed } from './listed-chats';
import { useBotSessions, type BotSessionEntry } from './use-bot-sessions';

/** A teammate's chat keeps its own title and shows their name, and never waits for this person. */
function toRow(localId: string, entry: BotSessionEntry, audience: Audience, mine: string): LinkedTreeRow {
  const own = entry.membershipId === mine;
  return {
    kind: 'linked',
    key: `shared:${entry.bot.id}:${entry.id}`,
    title: botChatTitle(entry, own),
    bot: own && (entry.kind === 'direct' || !entry.title),
    face: own && entry.kind === 'direct' && !entry.bot.removedAt,
    state: own && entry.waiting ? 'needs-you' : own && entry.running ? 'running' : 'idle',
    offline: entry.offline,
    updatedAt: Date.parse(entry.updatedAt),
    person: own ? undefined : personName(audience, entry.membershipId, mine),
    open: () => openBotChat(localId, entry, own),
  };
}

function Connected({ localId, scope }: { localId: string; scope: Scope }) {
  const { list } = useSharedBotList(localId);
  const { entries, issues } = useBotSessions(scope, [...(list?.bots ?? []), ...(list?.removed ?? [])]);
  const audience = useAudience(scope);
  const mine = scope.project.membershipId;
  const rows = useMemo(
    () => entries.map((entry) => toRow(localId, entry, audience, mine)),
    [entries, audience, mine, localId],
  );
  const listed = useMemo(
    () => ({ issues, own: entries.filter((entry) => entry.membershipId === mine) }),
    [entries, issues, mine],
  );
  usePublishLinkedChats(`shared-bots:${localId}`, localId, rows);
  usePublishListed(localId, listed);
  return null;
}

export function SharedChatSource({ localId }: { localId: string }) {
  const { scope } = useSharedBotList(localId);
  return scope ? <Connected localId={localId} scope={scope} /> : null;
}
