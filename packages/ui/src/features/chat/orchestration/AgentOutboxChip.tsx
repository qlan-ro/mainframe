import { useState } from 'react';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';
import { Bot, ClipboardCheck, X } from 'lucide-react';
import { useAuiState } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cancelAgentOutboxEntry } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { activeSessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { outboxHeadline } from '@/features/sessions/view-model/agent-provenance';
import { findSession, useSessionItems } from './use-session-items';

function useCancel(chatId: string | null) {
  const port = useDaemonPort();
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  async function cancel(entryId: string) {
    if (chatId == null) return;
    setPending((prev) => new Set(prev).add(entryId));
    try {
      await cancelAgentOutboxEntry(port, chatId, entryId);
    } catch (err) {
      // Usually a 404: the message went out between the render and the click.
      console.warn('[chat/AgentOutboxChip] cancel failed', err);
      mfToast.warning('That message was already sent');
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
    }
  }
  return { pending, cancel };
}

function taskResultStatus(delivery: AgentOutboxEntry['delivery'], isRunning: boolean | undefined) {
  if (delivery === 'stalled') return 'Delivery stalled';
  if (delivery === 'delivering' || !isRunning) return 'Delivering';
  return 'Waiting for this turn to end';
}

export function AgentOutboxChip() {
  const custom = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems));
  const chatId = useAuiState((s) => s.threadListItem?.remoteId ?? null);
  const items = useSessionItems();
  const { pending, cancel } = useCancel(chatId);
  const entries = custom?.agentOutbox ?? [];
  if (chatId == null || entries.length === 0) return null;

  const results = entries.filter((entry) => entry.systemOriginated);
  const messages = entries.filter((entry) => !entry.systemOriginated);
  const titleOf = (id: string) => `"${findSession(items, id)?.title ?? 'another chat'}"`;
  return (
    <>
      {results.map((entry) => (
        <div
          key={entry.entryId}
          data-testid="chat-composer-task-result"
          className="mb-2 flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground"
        >
          <ClipboardCheck aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            Task result · {entry.preview} · {taskResultStatus(entry.delivery, custom?.isRunning)}
          </span>
        </div>
      ))}
      {messages.length > 0 && (
        <div
          data-testid="chat-composer-agent-outbox-chip"
          className="mb-2 flex flex-col gap-1 rounded-lg border border-border bg-muted px-3 py-2"
        >
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Bot aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{outboxHeadline(messages, titleOf)}</span>
          </span>
          {messages.map((entry) => (
            <div key={entry.entryId} className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{entry.preview}</span>
              <Hint label="Don't send this message">
                <Button
                  data-testid={`chat-composer-agent-outbox-cancel-${entry.entryId}`}
                  aria-label="Don't send this message"
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending.has(entry.entryId)}
                  onClick={() => void cancel(entry.entryId)}
                  className="text-muted-foreground"
                >
                  <X />
                </Button>
              </Hint>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
