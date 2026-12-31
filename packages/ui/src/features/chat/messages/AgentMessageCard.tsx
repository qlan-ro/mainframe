import { DroppedDraft, droppedContent } from './DroppedDraft';
import { Bot, ListChecks, TriangleAlert } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { FadeName } from '../parts/FadeName';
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
  const label = title ?? 'another session';
  return open ? (
    <Hint label="Open this session">
      <button
        type="button"
        className="mf-link min-w-0 rounded-sm focus-visible:focus-line-inset"
        data-testid={`chat-prompt-sender-${chatId}`}
        onClick={open}
      >
        <FadeName>{label}</FadeName>
      </button>
    </Hint>
  ) : (
    <FadeLabel className="text-foreground">{label}</FadeLabel>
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
      label={result.automation ? 'Automation’s result' : 'Sub-agent’s result'}
      target={result.automation ?? title ?? result.chatId}
      mono={!result.automation && title === undefined}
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
  const named = reason.split(`${chatId}'s`).join("that session's").split(chatId);
  const note = named.join(title ? `“${title}”` : 'another session').replace(/^.*? was not delivered[.:]\s*/s, '');
  const why = note.charAt(0).toUpperCase() + note.slice(1);
  return unsent ? <DroppedDraft chatId={chatId} text={unsent} reason={why} /> : <Prose text={why} />;
}

/** `fromChatId` is where the message was headed, not who wrote it. */
function DroppedMessage({ message, messageId }: { message: AgentMessage; messageId: string }) {
  const { fromChatId: chatId, body, fromTitle } = message;
  return (
    <div className="w-full" data-text-part data-testid={`chat-agent-message-card-${messageId}`}>
      <MarkerPill
        defaultOpen
        keepIcon
        rowKey={`dropped:${messageId}`}
        testId={`chat-dropped-${messageId}`}
        icon={TriangleAlert}
        state="failed"
        label="Not delivered to"
        target={useChatTitle(chatId) ?? fromTitle ?? 'another session'}
      >
        <DroppedBody chatId={chatId} body={body} />
      </MarkerPill>
    </div>
  );
}

type AgentMessage = Extract<ParsedAgentText, { message: unknown }>['message'];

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
  if (message.kind === 'dropped') return <DroppedMessage message={message} messageId={messageId} />;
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
