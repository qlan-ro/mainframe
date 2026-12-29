/** A chat its provider's usage limit stopped: when it goes on, and what to do instead of waiting. */
import { useState } from 'react';
import {
  agentWithRoom,
  limitLine,
  limitStop,
  providerName,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import type { Chat } from '@qlan-ro/mainframe-types';
import { ClockIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { continueChat, waitForMe } from '@/lib/api/chats';
import { errorMessage } from '@/lib/error-message';
import { formatClock } from '@/lib/format-clock';
import { mfToast } from '@/lib/toast';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { useAdapters } from '@/store/adapters';
import { useQuotaStore } from '@/store/quota';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { STRIP_ACTION, STRIP_ROW } from './strip-chrome';

interface LimitedChat {
  chat: Chat;
  port: number;
}

export function useLimitedChat(): LimitedChat | null {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const port = useChatExtrasSelector((extras) => extras?.port);
  const stopped = chat?.stoppedBy?.by === 'limit' && !chat.isRunning;
  return stopped && port != null ? { chat, port } : null;
}

export function LimitRow({ chat, port }: LimitedChat) {
  const now = useNow();
  const installed = useAdapters().flatMap(({ id, installed }) => (installed ? [id] : []));
  const quotas = useQuotaStore((s) => s.byId);
  const [busy, setBusy] = useState(false);
  const limit = limitStop(chat.stoppedBy, now);
  if (!limit) return null;
  const other = chat.temporary ? undefined : agentWithRoom(chat.adapterId, installed, quotas, now);
  const run = (request: Promise<void>, failure: string) => {
    setBusy(true);
    void request
      .catch((error: unknown) => mfToast.error(failure, { description: errorMessage(error) }))
      .finally(() => setBusy(false));
  };
  const continueWith = (adapterId?: string) => run(continueChat(port, chat.id, adapterId), 'Couldn’t continue');
  const wait = (on: boolean) => run(waitForMe(port, chat.id, on), 'Couldn’t change when it continues');
  const action = (label: string, testId: string, onClick: () => void, main = false) => (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid={testId}
      aria-disabled={busy}
      onClick={busy ? undefined : onClick}
      className={cn(STRIP_ACTION, 'aria-disabled:opacity-50', main ? 'text-accent-ink' : 'text-foreground')}
    >
      {label}
    </Button>
  );
  return (
    <div role="listitem" data-testid="composer-limit" className={cn(STRIP_ROW, 'col-span-full flex flex-wrap gap-x-2')}>
      <ClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span role="status" className="min-w-40 flex-1 py-1 text-foreground">
        {limitLine(limit, providerName(chat.adapterId), now, formatClock)}
      </span>
      <span className="ml-auto flex items-center">
        {limit.byItself && action('Wait for me', 'composer-limit-wait', () => wait(true))}
        {!limit.byItself &&
          limit.resetsAt != null &&
          action('Continue by itself', 'composer-limit-resume', () => wait(false))}
        {limit.resetsAt == null && action('Continue', 'composer-limit-continue', () => continueWith(), true)}
        {other && action(`Continue with ${other.label}`, 'composer-limit-switch', () => continueWith(other.id), true)}
      </span>
    </div>
  );
}
