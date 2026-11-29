import { useEffect, useMemo, useState } from 'react';
import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import type { BackgroundActivityTask, BackgroundTask } from '@qlan-ro/mainframe-types';
import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { useLiveMessages } from '@/features/chat/runtime/use-live-messages';
import { useSessionItems } from '@/features/chat/orchestration/use-session-items';
import { delegatedTasksOf } from '@/features/sessions/view-model/agent-provenance';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { errorMessage } from '@/lib/error-message';
import {
  agentsAwaiting,
  anchorEntries,
  delegatedEntries,
  markNeedsYou,
  scheduledEntries,
  taskEntries,
  transcriptTools,
} from './activity-model';
import { useNow } from './background-activity-view';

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

const identity = (messages: readonly TranscriptMessage[]) => messages;

export function useActivityEntries() {
  const messages = useLiveMessages(identity);
  const extras = useChatExtras();
  const sessionItems = useSessionItems();
  const chatId = extras?.state.chatId;
  const permissions = extras?.permissions;
  const liveTasks = extras?.state.backgroundTasks;
  const hasMore = extras?.state.historyWindow?.hasMore;
  const [loaded, setLoaded] = useState<{ chatId: string; tasks: BackgroundTask[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const now = useNow(true);

  useEffect(() => {
    if (!chatId || chatId.startsWith('__LOCALID_')) return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const tasks = await listBackgroundTasks(chatId, request.signal);
        if (request.signal.aborted) return;
        setLoaded({ chatId, tasks });
        setLoadError(null);
      } catch (error) {
        if (!request.signal.aborted) setLoadError(errorMessage(error));
      } finally {
        if (!request.signal.aborted) timer = setTimeout(() => void refresh(), 5000);
      }
    };
    void refresh();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [chatId, liveTasks]);

  const entries = useMemo(() => {
    const tools = transcriptTools(messages);
    const tasks = loaded?.chatId === chatId && loaded ? loaded.tasks : fallbackTasks(liveTasks);
    const delegated = chatId ? delegatedTasksOf(sessionItems, chatId) : [];
    const pending = new Set(Object.values(permissions ?? {}).map((entry) => entry.request.toolUseId));
    return anchorEntries(
      [
        ...markNeedsYou(taskEntries(tasks, tools), agentsAwaiting(messages, pending)),
        ...delegatedEntries(delegated, tools),
        ...scheduledEntries(tools),
      ],
      messages,
      hasMore,
    ).sort((a, b) => b.startedAt - a.startedAt);
  }, [messages, loaded, chatId, liveTasks, sessionItems, permissions, hasMore]);

  return {
    entries,
    chatId,
    adapterId: extras?.state.chatConfig?.adapterId,
    loadError,
    now,
  };
}
