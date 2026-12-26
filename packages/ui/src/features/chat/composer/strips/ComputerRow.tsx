/** The Mac app a chat uses or asks for, first in the strip above the composer and never folded away. */
import { FadeLabel } from '@/components/ui/fade-label';
import { MousePointerClick } from 'lucide-react';
import { approveText, type ComputerNotice } from '@qlan-ro/mainframe-client-core/computer/notice';
import type { ComputerMode } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useChatComputer, type ChatComputer } from '@/features/computer-use/use-computer';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { useWorkerLabel } from '@/features/projects/placement/use-worker-label';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { RowStatus, StopAction } from './ActivityRow';
import { STRIP_ACTION, STRIP_COLUMNS, STRIP_ROW, TOP_STRIP } from './strip-chrome';

const MODES: Record<ComputerMode, string> = { seeOnly: 'see only', seeAndControl: 'see and control' };

function useWhose() {
  const worker = useActiveWorkerId();
  const label = useWorkerLabel(worker);
  return { worker, whose: worker === LOCAL_WORKER ? 'this Mac’s' : `${label}’s` };
}

function noticeText(notice: ComputerNotice, whose: string): string {
  if (notice.kind === 'ended') return notice.text;
  if (notice.kind === 'active') return `Using ${notice.app}`;
  return approveText(notice.question, whose, notice.app);
}

function DismissComputer({ dismiss }: Pick<ChatComputer, 'dismiss'>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid="composer-computer-dismiss"
      onClick={dismiss}
      className={cn(STRIP_ACTION, 'col-span-2 justify-self-end text-ink-secondary')}
    >
      Dismiss
    </Button>
  );
}

export function ComputerRow({ chatId, computer }: { chatId: string; computer: ChatComputer }) {
  const { notice, stop, dismiss } = computer;
  const { whose, worker } = useWhose();
  if (!notice) return null;
  const ended = notice.kind === 'ended';
  return (
    <div
      role="listitem"
      data-testid="composer-computer"
      data-state={notice.kind}
      data-needs-you={notice.kind === 'waiting' || undefined}
      className={cn(STRIP_ROW, 'sticky top-0 z-10 col-span-full grid grid-cols-subgrid rounded-none bg-card')}
    >
      <MousePointerClick aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span
        role="status"
        className={cn(
          'min-w-0',
          notice.kind !== 'active' && 'py-1 text-balance wrap-anywhere',
          !ended && 'text-foreground',
        )}
      >
        {notice.kind === 'active' ? <FadeLabel>{noticeText(notice, whose)}</FadeLabel> : noticeText(notice, whose)}
      </span>
      {ended ? (
        <DismissComputer dismiss={dismiss} />
      ) : (
        <>
          <StopAction
            title="Computer Use"
            request={stop}
            work={JSON.stringify([worker, chatId, 'computer'])}
            testId="composer-computer-stop"
          />
          <RowStatus needsYou={notice.kind === 'waiting'}>
            {notice.kind === 'waiting' ? 'needs you' : MODES[notice.mode]}
          </RowStatus>
        </>
      )}
    </div>
  );
}

/** A side chat has no other ongoing work to show, but its app can still be stopped. */
export function ComputerStrip() {
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId);
  const computer = useChatComputer(chatId);
  if (!chatId || !computer.notice) return null;
  return (
    <div className={TOP_STRIP} data-testid="composer-computer-strip">
      <div role="list" aria-label="Computer Use" className={cn(STRIP_COLUMNS, 'flex-1')}>
        <ComputerRow chatId={chatId} computer={computer} />
      </div>
    </div>
  );
}
