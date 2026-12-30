'use client';

/**
 * Every request waiting on the user in this chat (G5): its own, its sub-agents'
 * (they arrive in the same queue), its delegated tasks' and those of the bots it asked. The requests its
 * turn waits on come first, oldest first, so work running apart from the turn,
 * such as a background agent or a delegated task, never hides one. The rest
 * follow, oldest first.
 */
import { useMemo } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AdapterInfo, ExecutionMode } from '@qlan-ro/mainframe-types';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { subAgentName } from '@/lib/sub-agent-name';
import { useAdapters } from '@/store/adapters';
import { useChatExtras } from '../runtime/chat-extras';
import { useLiveMessages } from '../runtime/use-live-messages';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useDelegatedGates, type DelegatedGate } from './delegated-gates-store';
import type { ReplyFn } from './gate-types';
import { subagentOf } from './subagent-of';

/** Who is asking, when it is not the session itself. */
export interface GateSource {
  name: string;
  title: string;
  /** Whether an activity entry is this asker's row. */
  matches: (entry: ActivityEntry) => boolean;
}

export interface PendingGate {
  /** Unique across the chats that ask: the same request id in two chats is two gates. */
  key: string;
  /** The chat that asks. */
  chatId: string;
  entry: ChatPermissionEntry;
  reply: ReplyFn;
  adapterId: string | undefined;
  /** The asking chat's permission mode. */
  mode: ExecutionMode | undefined;
  /** When the question goes on without an answer (epoch ms). */
  goesOnAt?: number;
  from: GateSource | null;
  /** A delegated task's or a bot's: its chat may work in another folder than this one. */
  elsewhere?: boolean;
}

export interface GateQueue {
  /** The chat on screen. */
  chatId?: string;
  /** The oldest request the turn waits on, else the oldest of all. */
  front: PendingGate | undefined;
  /** How many wait behind the front one. */
  more: number;
  /** The sub-agents' own Agent calls with a request pending. */
  waitingCalls: ReadonlySet<string>;
}

const NO_MESSAGES: readonly TranscriptMessage[] = [];

const notReady: ReplyFn = () => Promise.reject(new Error('The session isn’t ready yet'));

function delegatedGates(
  byTask: Readonly<Record<string, DelegatedGate>>,
  chatId: string | undefined,
  adapters: readonly AdapterInfo[],
): PendingGate[] {
  return Object.values(byTask).flatMap((gate) => {
    if (gate.parentChatId !== chatId) return [];
    const from: GateSource = {
      name: [
        gate.bot ? gate.title : subAgentName(adapters.find((a) => a.id === gate.adapterId)?.name),
        gate.parentTitle && `in “${gate.parentTitle}”`,
      ]
        .filter(Boolean)
        .join(' '),
      title: gate.title,
      matches: (row) => row.delegated?.taskId === gate.topTaskId,
    };
    const { reply, adapterId, mode, clocks, chatId: asker } = gate;
    return gate.entries.map((entry) => ({
      key: `${asker}:${entry.requestId}`,
      chatId: asker,
      entry,
      reply,
      adapterId,
      mode,
      goesOnAt: clocks?.[entry.request.requestId],
      from,
      elsewhere: true,
    }));
  });
}

export function useGateQueue(): GateQueue {
  const extras = useChatExtras();
  const permissions = extras?.permissions;
  const pending = permissions != null && Object.keys(permissions).length > 0;
  // Read the transcript only while something waits: naming the sub-agent needs it.
  const messages = useLiveMessages((all) => (pending ? all : NO_MESSAGES));
  const chatId = extras?.state.chatId;
  const adapterId = extras?.state.chatConfig?.adapterId;
  const mode = extras?.state.chatConfig?.permissionMode;
  const clocks = extras?.state.chatConfig?.questionClocks;
  const reply = extras?.replyToPermission;
  const history = extras?.state.historyWindow;
  const hasOlder = history?.hasMore === true || history?.detached !== undefined;
  const byTask = useDelegatedGates((s) => s.byTask);
  const adapters = useAdapters();

  return useMemo(() => {
    const own = Object.values(permissions ?? {})
      .filter((entry): entry is ChatPermissionEntry => entry != null)
      .map((entry) => ({ entry, agent: subagentOf(messages, entry.request, hasOlder) }));
    const ranked = [
      ...own.map(({ entry, agent }) => ({
        apart: agent?.background === true,
        gate: {
          key: `${chatId}:${entry.requestId}`,
          chatId: chatId ?? '',
          entry,
          reply: reply ?? notReady,
          adapterId,
          mode,
          goesOnAt: clocks?.[entry.request.requestId],
          from: agent && {
            name: agent.name,
            title: agent.title,
            matches: (row: ActivityEntry) =>
              agent.toolCallId !== undefined && row.source?.toolCallId === agent.toolCallId,
          },
        },
      })),
      ...delegatedGates(byTask, chatId, adapters).map((gate) => ({ apart: true, gate })),
    ];
    ranked.sort((a, b) => Number(a.apart) - Number(b.apart) || a.gate.entry.askedAt - b.gate.entry.askedAt);
    const queue: PendingGate[] = ranked.map(({ gate }) => gate);
    return {
      chatId,
      front: queue[0],
      more: Math.max(0, queue.length - 1),
      waitingCalls: new Set(own.flatMap(({ agent }) => agent?.toolCallId ?? [])),
    };
  }, [permissions, messages, hasOlder, reply, adapterId, mode, clocks, byTask, chatId, adapters]);
}
