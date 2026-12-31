import { useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { isDraftSessionId } from '@/store/layout-persist';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { useDraftConfig } from '../../sessions/runtime/draft-config';
import { endRunOn, runOnBlocks } from '../../sessions/run-on/run-on-handoff';

const TITLE_LENGTH = 80;

/** The project the session asks in: null when it has none to ask in, undefined while that isn't known. */
function useProject(conversation: string, threadId?: string): string | null | undefined {
  const chat = useChatExtrasSelector((extras) => {
    const config = extras?.state.chatConfig;
    if (config?.id !== conversation) return;
    if (config.temporary) return null;
    return config.noProject ? MY_WORK : config.projectId;
  });
  const draft = useDraftConfig(isDraftSessionId(conversation) ? conversation : null);
  const known = chat !== undefined ? chat : draft && (draft.temporary ? null : draft.projectId);
  const [last, setLast] = useState<{ threadId?: string; project: string | null }>();
  if (known !== undefined && (last?.threadId !== threadId || last?.project !== known))
    setLast({ threadId, project: known });
  // A draft's setup goes before its new chat says which project it is in; the question is still being sent then.
  return known !== undefined || last?.threadId !== threadId ? known : last?.project;
}

/** The last message the worker has. */
export function lastMessageId(messages: ChatThreadState['messages'] = []): string | undefined {
  return [...messages].reverse().find((message) => message.id && !messageMeta(message)?.pending)?.id;
}

export function useAskingSession(conversation: string) {
  const aui = useAui();
  const threadId = useActiveThreadId();
  const projectId = useProject(conversation, threadId);

  /** The chat to ask from. A draft gets one first, named after the question: no message of its own will name it. */
  async function open(question: string): Promise<string> {
    if (!isDraftSessionId(conversation)) return conversation;
    if (runOnBlocks(conversation)) throw new ConsultRefused('Confirm this session’s project before you ask a bot.');
    const item = aui.threads.item({ id: conversation });
    const { remoteId } = await item.initialize().catch(() => {
      throw new ConsultRefused('Couldn’t start this session. Nothing was sent.');
    });
    endRunOn(conversation);
    const lines = question.trim().split('\n');
    // Above what was typed may stand a quote, or the marker of a capture.
    const title = lines.find((line) => line.trim() && !/^[<>]/.test(line)) ?? question;
    void Promise.resolve(item.rename(title.slice(0, TITLE_LENGTH))).catch((error: unknown) =>
      console.warn('[projects] could not name the session after its question', error),
    );
    return remoteId;
  }

  return {
    threadId,
    projectId: projectId ?? undefined,
    draft: isDraftSessionId(conversation),
    open,
    lastMessageId: () => lastMessageId(chatControllerRegistry.get(conversation)?.getState().messages),
  };
}
