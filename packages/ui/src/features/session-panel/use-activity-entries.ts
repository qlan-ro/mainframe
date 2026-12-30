import { useEffect, useMemo, useState } from 'react';
import { shallow } from 'zustand/shallow';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { isTerminalTaskStatus, type BackgroundActivityTask, type BackgroundTask } from '@qlan-ro/mainframe-types';
import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { useLiveMessages } from '@/features/chat/runtime/use-live-messages';
import { findSession, useSessionItems } from '@/features/chat/orchestration/use-session-items';
import { delegatedTasksOf } from '@/features/sessions/view-model/agent-provenance';
import {
  type ActivityTaskSnapshot,
  retryActivityTasks,
  subscribeActivityTasks,
  updateActivityTasks,
} from './activity-task-poll';
import { agentsAwaiting, anchorEntries } from './activity-anchor';
import { type ActivityEntry, delegatedEntries, markNeedsYou, scheduledEntries, taskEntries } from './activity-model';
import { transcriptTools } from './activity-tools';
import { useNow } from './background-activity-view';
import { useAdaptersStore } from '@/store/adapters';

function fallbackTasks(liveTasks?: Readonly<Record<string, BackgroundActivityTask>>): BackgroundTask[] {
  return Object.values(liveTasks ?? {}).map((live) => ({
    id: live.id,
    kind: live.kind,
    toolName: 'Bash',
    toolUseId: '',
    command: '',
    description: live.description,
    outputPath: null,
    startedAt: live.startedAt,
    endedAt: null,
    status: 'running',
    lastOutputLine: null,
    summary: null,
    usage: null,
    workflowName: live.workflowName,
    runId: live.runId,
  }));
}

function reconcileTasks(snapshot: ActivityTaskSnapshot | undefined, liveTasks: Parameters<typeof fallbackTasks>[0]) {
  if (!snapshot?.tasks) return fallbackTasks(liveTasks);
  if (snapshot.liveTasks === liveTasks) return snapshot.tasks;

  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  for (const id of Object.keys(snapshot.liveTasks ?? {})) {
    if (!liveTasks?.[id] && tasks.get(id)?.status === 'running') tasks.delete(id);
  }
  for (const task of fallbackTasks(liveTasks)) {
    if (liveTasks?.[task.id] !== snapshot.liveTasks?.[task.id]) {
      const listed = tasks.get(task.id);
      if (listed?.status !== 'running') tasks.set(task.id, task);
    }
  }
  return [...tasks.values()];
}

/** A move ends what the agent scheduled in the original. */
function endedByMove(entry: ActivityEntry): ActivityEntry {
  if (entry.state !== 'scheduled') return entry;
  return { ...entry, state: 'stopped', outcome: 'stopped when the session moved' };
}

interface EntryInputs {
  readonly messages: readonly TranscriptMessage[];
  readonly loaded: ActivityTaskSnapshot | undefined;
  readonly liveTasks: Parameters<typeof fallbackTasks>[0];
  readonly delegated: ReturnType<typeof delegatedTasksOf>;
  readonly permissions: NonNullable<ReturnType<typeof useChatExtras>>['permissions'] | undefined;
  readonly hasMore: boolean | undefined;
  readonly moved: boolean;
  readonly adapters: ReturnType<typeof useAdaptersStore.getState>['byId'];
}

function buildEntries(inputs: EntryInputs): ActivityEntry[] {
  const { messages, loaded, liveTasks, delegated, permissions, hasMore, moved, adapters } = inputs;
  const tools = transcriptTools(messages);
  const pending = new Set(Object.values(permissions ?? {}).map((entry) => entry.request.toolUseId));
  return anchorEntries(
    [
      ...markNeedsYou(taskEntries(reconcileTasks(loaded, liveTasks), tools), agentsAwaiting(messages, pending)),
      ...delegatedEntries(delegated, tools, adapters),
      ...(moved ? scheduledEntries(tools).map(endedByMove) : scheduledEntries(tools)),
    ],
    messages,
    hasMore,
  ).sort((a, b) => b.startedAt - a.startedAt);
}

/** Each caller derives its own delegated rows, so those compare by value. */
const sameInputs = (a: EntryInputs, b: EntryInputs): boolean =>
  shallow({ ...a, delegated: null }, { ...b, delegated: null }) &&
  a.delegated.length === b.delegated.length &&
  a.delegated.every((row, i) => shallow(row, b.delegated[i]));

const built = new WeakMap<EntryInputs['messages'], { inputs: EntryInputs; entries: ActivityEntry[] }>();

/** The panel and the composer strip show the same entries: the second one to ask takes what the first one built. */
function sharedEntries(inputs: EntryInputs): ActivityEntry[] {
  const last = built.get(inputs.messages);
  if (last && sameInputs(last.inputs, inputs)) return last.entries;
  const entries = buildEntries(inputs);
  built.set(inputs.messages, { inputs, entries });
  return entries;
}

const identity = (messages: readonly TranscriptMessage[]) => messages;

/** A chat the daemon does not have yet has no tasks to read. */
const isSaved = (chatId: string | undefined): chatId is string => !!chatId && !chatId.startsWith('__LOCALID_');

export function useActivityEntries() {
  const messages = useLiveMessages(identity);
  const extras = useChatExtras();
  const sessionItems = useSessionItems();
  const chatId = extras?.state.chatId;
  const permissions = extras?.permissions;
  const liveTasks = extras?.state.backgroundTasks;
  const hasMore = extras?.state.historyWindow?.hasMore;
  const [loaded, setLoaded] = useState<ActivityTaskSnapshot>();
  const delegated = useMemo(() => (chatId ? delegatedTasksOf(sessionItems, chatId) : []), [chatId, sessionItems]);
  const hasActiveDelegated = delegated.some((row) => !isTerminalTaskStatus(row.status) || row.resumedState != null);
  const moved = chatId !== undefined && findSession(sessionItems, chatId)?.custom.moved !== undefined;
  const adapters = useAdaptersStore((s) => s.byId);
  const now = useNow(true);

  useEffect(() => {
    if (!isSaved(chatId)) return;
    return subscribeActivityTasks(chatId, setLoaded);
  }, [chatId]);

  useEffect(() => {
    if (chatId) updateActivityTasks(chatId, liveTasks, hasActiveDelegated);
  }, [chatId, liveTasks, hasActiveDelegated]);

  const snapshot = loaded?.chatId === chatId ? loaded : undefined;
  const entries = useMemo(
    () => sharedEntries({ messages, loaded: snapshot, liveTasks, delegated, permissions, hasMore, moved, adapters }),
    [messages, snapshot, liveTasks, delegated, permissions, hasMore, moved, adapters],
  );

  return {
    entries,
    chatId,
    adapterId: extras?.state.chatConfig?.adapterId,
    /** Whether the task list has been read, so what `entries` holds is all there is. */
    known: !isSaved(chatId) || snapshot?.tasks !== undefined,
    loadError: snapshot?.error ?? null,
    retry: () => retryActivityTasks(chatId ?? ''),
    now,
  };
}
