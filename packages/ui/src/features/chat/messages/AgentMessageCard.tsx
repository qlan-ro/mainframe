import { Bot, ListChecks, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useChatTitle } from '../orchestration/use-session-items';
import { MarkerPill } from '../tools/markers/MarkerPill';
import { Prose } from './turn/Prose';
import { ReadMoreBubble } from './ReadMoreBubble';
import { UserBubble } from './UserBubble';
import type {
  ParsedAgentText,
  TaskResultMarker,
} from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';

function CardShell({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div
      data-testid={testId}
      data-text-part
      // No data-slot, so the user turn's end alignment skips it and the
      // column's stretch makes it full width.
      className="w-full overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      {children}
    </div>
  );
}

function Header({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2 border-b border-border bg-muted px-3 py-1.5">
      {icon}
      <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">{children}</span>
    </div>
  );
}

function ChatName({ chatId, written }: { chatId: string; written?: string }) {
  const title = useChatTitle(chatId) ?? written;
  return title ? <span className="text-foreground">{title}</span> : 'another chat';
}

function Body({ text }: { text: string }) {
  return <Prose text={text} className="px-3 py-2.5 text-sm" />;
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
  const named = body.split(`${chatId}'s`).join("that chat's").split(chatId);
  return <Body text={named.join(title ? `“${title}”` : 'another chat')} />;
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
      <CardShell testId={`chat-agent-message-card-${messageId}`}>
        <Header icon={<TriangleAlert className="size-3.5 shrink-0 text-fail" />}>Message not delivered</Header>
        <DroppedBody chatId={message.fromChatId} body={message.body} />
      </CardShell>
    );
  }
  return (
    <UserBubble
      testId={`chat-agent-message-card-${messageId}`}
      attribution={
        <div
          data-testid="chat-agent-message-attribution"
          data-text-part
          className="flex min-w-0 items-center gap-1.5 self-end px-3 text-xs font-medium text-muted-foreground"
        >
          <Bot aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">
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
