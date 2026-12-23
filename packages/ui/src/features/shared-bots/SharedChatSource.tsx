/** Publishes a shared project's bot chats to the sidebar. Draws nothing. */
import { useMemo } from 'react';
import { usePublishLinkedChats } from '../sessions/sidebar/linked-chats';
import type { LinkedTreeRow } from '../projects/project-tree';
import { openSharedSession } from './api';
import { personName, useAudience, type Audience, type Scope } from './audience';
import { useBotIssues } from './bot-issues';
import { useSharedBotList } from './bots';
import { useBotSessions, type BotSessionEntry } from './use-bot-sessions';

/** An own chat opens from its bot or from the session that asked, so it has a row only while it runs or waits. */
function isListed(entry: BotSessionEntry, mine: string) {
  const busy = !entry.offline && (entry.running || entry.waiting);
  return entry.membershipId !== mine || busy || !!entry.bot.removedAt;
}

/** A teammate's chat keeps its own title and shows their name, and never waits for this person. */
function toRow(localId: string, entry: BotSessionEntry, audience: Audience, mine: string): LinkedTreeRow {
  const own = entry.membershipId === mine;
  return {
    kind: 'linked',
    key: `shared:${entry.bot.id}:${entry.id}`,
    title: (!(own && entry.kind === 'direct') && entry.title) || entry.bot.name,
    state: own && entry.waiting ? 'needs-you' : own && entry.running ? 'running' : 'idle',
    offline: entry.offline,
    updatedAt: Date.parse(entry.updatedAt),
    person: own ? undefined : personName(audience, entry.membershipId, mine),
    open: () => openSharedSession(localId, entry.bot.id, entry.id),
  };
}

function Connected({ localId, scope }: { localId: string; scope: Scope }) {
  const { list } = useSharedBotList(localId);
  const { entries, issues } = useBotSessions(scope, [...(list?.bots ?? []), ...(list?.removed ?? [])]);
  const audience = useAudience(scope);
  const mine = scope.project.membershipId;
  const rows = useMemo(
    () => entries.filter((entry) => isListed(entry, mine)).map((entry) => toRow(localId, entry, audience, mine)),
    [entries, audience, mine, localId],
  );
  usePublishLinkedChats(`shared-bots:${localId}`, localId, rows);
  useBotIssues(localId, issues);
  return null;
}

export function SharedChatSource({ localId }: { localId: string }) {
  const { scope } = useSharedBotList(localId);
  return scope ? <Connected localId={localId} scope={scope} /> : null;
}
