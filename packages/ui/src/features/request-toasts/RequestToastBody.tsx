import { Hint } from '@/components/ui/hint';
import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { STATE_WORDS } from '@/features/shared/StateWord';
import { forgetFailure, type HeldFailure } from './held-failures';
import type { Action, RequestToast } from './describe-gate';
import { gateWords, requestSummary } from './request-model';

function CommandText({ text, note, saves }: NonNullable<RequestToast['command']>) {
  return (
    <>
      <p
        data-testid="request-toast-command"
        dir="ltr"
        className="stored-order font-mono text-command wrap-anywhere whitespace-pre-wrap"
      >
        {text}
      </p>
      {[note, saves].map(
        (line) =>
          line && (
            <p key={line} className="text-xs wrap-anywhere opacity-75">
              {line}
            </p>
          ),
      )}
    </>
  );
}

/** A request's text and buttons, drawn in the description slot of its sonner toast. */
export function RequestToastBody({ request, queued = false }: { request: RequestToast; queued?: boolean }) {
  return (
    <div data-request-key={request.key} className="flex flex-col gap-1.5">
      {request.command ? (
        <CommandText {...request.command} />
      ) : (
        <p
          className={cn('wrap-anywhere', request.storedOrder && 'stored-order font-mono text-xs whitespace-pre-wrap')}
          dir={request.storedOrder ? 'ltr' : 'auto'}
        >
          {request.description}
        </p>
      )}
      <RequestToastActions request={request} queued={queued} />
    </div>
  );
}

interface QueueProps {
  current: RequestToast;
  expanded: boolean;
  toggle: () => void;
  requests: readonly RequestToast[];
  failed?: readonly HeldFailure[];
  select: (key: string) => void;
}

export function RequestGroupBody({ requests, failed = [], select, current, expanded, toggle }: QueueProps) {
  const open = current.actions.find((item) => item.id === 'open-session');
  if (!requests.length && !failed.length) return null;
  const counts = [
    requests.length > 0 && `${requests.length} more waiting`,
    failed.length > 0 && `${failed.length} failed`,
  ];
  const kinds = [requestSummary(requests.map((item) => item.asks)), failed.length > 0 && `${failed.length} failed`];
  return (
    <div className="mt-2 border-t border-current/20 pt-1.5">
      <div className="flex items-center justify-between" data-request-actions="">
        <Hint label={kinds.filter(Boolean).join(', ')}>
          <button
            type="button"
            aria-expanded={expanded}
            data-testid="request-toast-waiting"
            className="flex items-center gap-1 py-1 focus-visible:focus-line"
            onClick={toggle}
          >
            {counts.filter(Boolean).join(', ')}
            <ChevronDown aria-hidden className={cn('size-3', !expanded && '-rotate-90')} />
          </button>
        </Hint>
        {open && !open.main && (
          <button
            type="button"
            data-testid="request-toast-open-session"
            data-button=""
            data-cancel=""
            onClick={open.run}
          >
            {open.label}
          </button>
        )}
      </div>
      {expanded && <WaitingList requests={requests} failed={failed} select={select} />}
    </div>
  );
}

export function RequestTitle({ request, later }: { request: RequestToast; later: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <span className="min-w-0 flex-1">
        <FadeLabel>
          {request.title} · {request.session}
        </FadeLabel>
      </span>
      <Hint label="Later">
        <button
          type="button"
          data-testid="request-toast-later"
          aria-label="Later"
          className="shrink-0 rounded-full p-1 opacity-0 hover:bg-sidebar-accent focus-visible:focus-line [[data-sonner-toast]:hover_&]:opacity-100 [[data-sonner-toast]:focus-within_&]:opacity-100"
          onClick={later}
        >
          <X aria-hidden className="size-3.5" />
        </button>
      </Hint>
    </div>
  );
}

function RequestToastActions({ request, queued }: { request: RequestToast; queued: boolean }) {
  const [answering, setAnswering] = useState(false);

  async function invoke(action: Action) {
    if (action.id === 'open-session') {
      action.run();
      return;
    }
    setAnswering(true);
    try {
      await action.run();
    } catch (error) {
      if (request.kind === 'gate') {
        mfToast.error('Couldn’t send your answer', {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      setAnswering(false);
    }
  }

  return (
    <div data-request-actions="" className="flex flex-wrap justify-end gap-1.5">
      {request.actions
        .filter((action) => !queued || action.main || action.id !== 'open-session')
        .map((action) => (
          <button
            key={action.id}
            type="button"
            data-button=""
            data-cancel={action.main ? undefined : ''}
            className="max-w-full disabled:cursor-not-allowed disabled:opacity-50"
            disabled={action.disabled || (answering && action.id !== 'open-session')}
            onClick={() => void invoke(action)}
            data-testid={`request-toast-${action.id}`}
          >
            {action.label}
          </button>
        ))}
    </div>
  );
}

const WAITING_ROW =
  'flex w-full items-center gap-2 rounded-md p-1 text-start hover:bg-sidebar-accent focus-visible:focus-line-inset';

function WaitingRow({
  session,
  word,
  testId,
  onClick,
}: Record<'session' | 'word' | 'testId', string> & { onClick: () => void }) {
  return (
    <button type="button" data-testid={testId} className={WAITING_ROW} onClick={onClick}>
      <span className="min-w-0 flex-1">
        <FadeLabel>{session}</FadeLabel>
      </span>
      <span className="text-meta text-muted-foreground">{word}</span>
    </button>
  );
}

function WaitingList({ requests, failed = [], select }: Pick<QueueProps, 'requests' | 'failed' | 'select'>) {
  return (
    <div className="max-h-[32vh] overflow-auto">
      {requests.map((item) => (
        <WaitingRow
          key={item.key}
          testId={`request-toast-pick-${item.key}`}
          session={item.session}
          word={item.asks === 'worktree' ? item.title : gateWords[item.asks]}
          onClick={() => select(item.key)}
        />
      ))}
      {failed.map(({ chatId, session }) => (
        <WaitingRow
          key={chatId}
          testId={`request-toast-failed-${chatId}`}
          session={session}
          word={STATE_WORDS.failed}
          onClick={() => {
            openSessionById(chatId);
            forgetFailure(chatId);
          }}
        />
      ))}
    </div>
  );
}
