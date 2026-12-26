import { DroppedDraft, droppedContent } from './DroppedDraft';
import { Bot, ListChecks, TriangleAlert } from 'lucide-react';
import { RowDisclosure } from './turn/RowDisclosure';
import { useChatTitle, useOpenSender } from '../orchestration/use-session-items';
import { MarkerPill } from '../tools/markers/MarkerPill';
import { Prose } from './turn/Prose';
import { ReadMoreBubble } from './ReadMoreBubble';
import { UserBubble } from './UserBubble';
import type {
  ParsedAgentText,
  TaskResultMarker,
} from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';

function ChatName({ chatId, written }: { chatId: string; written?: string }) {
  const title = useChatTitle(chatId) ?? written;
  const open = useOpenSender(chatId);
  const label = title ?? 'another chat';
  return open ? (
    <button
      type="button"
      className="mf-link min-w-0 overflow-hidden whitespace-nowrap mask-r-from-90% rounded-sm focus-visible:focus-line-inset"
      data-testid={`chat-prompt-sender-${chatId}`}
      title={label}
      onClick={open}
    >
      {label}
    </button>
  ) : (
    <span className="min-w-0 overflow-hidden whitespace-nowrap mask-r-from-90% text-foreground" title={label}>
      {label}
    </span>
  );
}

/**
 * A delegated task's result whose own card isn't in the loaded history (T1f):
 * one line on the spine, so the result is not lost.
 */
function TaskResultLine({ result }: { result: TaskResultMarker }) {
  const title = useChatTitle(result.chatId);
  const status = result.status === 'cancelled' ? 'stopped' : result.status.replace(/_/g, ' ');
  return (
    <MarkerPill
      rowKey={`task-result:${result.taskId}`}
      testId={`chat-task-result-${result.taskId}`}
      icon={ListChecks}
      label="Task result"
      target={title ?? result.chatId}
      mono={title === undefined}
      receipt={status}
      state={result.status === 'failed' ? 'failed' : 'done'}
    >
      {result.body && <Prose text={result.body} />}
    </MarkerPill>
  );
}

/** Notes the daemon wrote before it named chats hold the raw id. */
function DroppedBody({ chatId, body }: { chatId: string; body: string }) {
  const title = useChatTitle(chatId);
  const { reason, unsent } = droppedContent(body);
  const named = reason.split(`${chatId}'s`).join("that chat's").split(chatId);
  return (
    <>
      <Prose text={named.join(title ? `“${title}”` : 'another chat').replace(/^Your queued message/, 'Message')} />
      {unsent && <DroppedDraft chatId={chatId} text={unsent} />}
    </>
  );
}

export function AgentMessageCard({ parsed, messageId }: { parsed: ParsedAgentText; messageId: string }) {
  if (parsed.type === 'task-results') {
    return (
      <div data-text-part className="flex flex-col gap-1.5">
        {parsed.results.map((result) => (
          <TaskResultLine key={result.taskId} result={result} />
        ))}
      </div>
    );
  }
  const { message } = parsed;
  // `dropped` is a delivery notice, not an attributed turn: its `fromChatId`
  // is the target the send was headed to, not a speaker, so the header names
  // only the notice — the body (the daemon's note) already says which chat.
  if (message.kind === 'dropped') {
    return (
      <div className="w-full" data-text-part data-testid={`chat-agent-message-card-${messageId}`}>
        <RowDisclosure
          defaultOpen
          rowKey={`dropped:${messageId}`}
          testId={`chat-dropped-${messageId}`}
          name="Message not delivered"
          verb="Message not delivered"
          status="error"
          icon={<TriangleAlert className="size-3.5 text-fail" />}
        >
          <DroppedBody chatId={message.fromChatId} body={message.body} />
        </RowDisclosure>
      </div>
    );
  }
  return (
    <UserBubble
      testId={`chat-agent-message-card-${messageId}`}
      attribution={
        <div
          data-testid="chat-agent-message-attribution"
          data-text-part
          className="flex max-w-full min-w-0 items-center gap-1.5 self-end px-3 text-xs font-medium text-muted-foreground"
        >
          <Bot aria-hidden className="size-3.5 shrink-0" />
          <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
            {message.kind === 'launch' ? 'Started by' : 'From'}{' '}
            <ChatName chatId={message.fromChatId} written={message.fromTitle} />
          </span>
        </div>
      }
    >
      <ReadMoreBubble measureText={message.body}>
        <Prose text={message.body} />
      </ReadMoreBubble>
    </UserBubble>
  );
}
