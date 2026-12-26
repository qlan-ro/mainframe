import { Hint } from '@/components/ui/hint';
import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { answerKey } from '../chat/gates/answers';
import { buildAskUserQuestionResponse, buildOptionResponse } from '../chat/gates/build-control-response';
import type { ReplyFn } from '../chat/gates/gate-types';
import { grantLines, readSuggestions } from '../chat/gates/permission-grants';
import { visibleLine, visibleName, visibleText } from '../chat/gates/visible-text';
import { gateKind, gateKinds, gateWords, requestSummary, simpleQuestion, type RequestKind } from './request-model';

interface Action {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  /** The answer to lead with, told by what it does and never by its place. */
  main?: boolean;
  disabled?: boolean;
}

export interface RequestToast {
  key: string;
  kind: 'gate' | 'worktree';
  asks: RequestKind;
  chatId: string;
  time: number;
  session: string;
  title: string;
  description: string;
  storedOrder?: boolean;
  actions: Action[];
}

const optionLabels: Record<string, string> = {
  allow_once: 'Allow once',
  allow_always: 'Always allow',
  reject_once: 'Reject',
};

interface GateBody extends Pick<RequestToast, 'description' | 'storedOrder' | 'actions'> {
  /** The toast cannot show all that is asked. */
  hidden: boolean;
}

const PATHS = ['cwd', 'file_path', 'path'];

function toolActions(entry: ChatPermissionEntry, reply: ReplyFn): GateBody {
  const { input, suggestions } = entry.request;
  const args = Object.entries(input);
  const target = args
    .map(([key, value]) => {
      const spellOut = PATHS.includes(key) ? visibleName : visibleText;
      const shown = typeof value === 'string' ? spellOut(value) : '';
      return args.length > 1 ? `${key}: ${shown}` : shown;
    })
    .join(' · ');
  const name = visibleName(entry.request.toolName);
  const canShowTarget =
    !entry.synthesizedRequest &&
    args.length > 0 &&
    args.length <= 2 &&
    args.every(
      ([key, value]) =>
        ['command', 'cwd', 'file_path', 'path', 'url'].includes(key) &&
        typeof value === 'string' &&
        value.trim() !== '' &&
        !/[\r\n\t]/.test(value),
    ) &&
    target.length <= 190;
  const { updates, omitted } = readSuggestions(suggestions);
  const grants = grantLines(updates).map(({ verb, subject, where }) => `${verb} ${subject} ${where}`);
  const grantText = grants.join(', ');
  const canShowGrants = omitted.length === 0 && grantText.length <= 130;
  const actions = entry.options.flatMap((option) => {
    const label = option.kind === 'allow_always' && !grantText ? option.name : optionLabels[option.kind];
    if (!label || (!canShowTarget && option.kind !== 'reject_once')) return [];
    if (option.kind === 'allow_always' && !canShowGrants) return [];
    return [
      {
        id: option.optionId,
        label,
        main: option.kind === 'allow_once',
        run: () => reply(buildOptionResponse(entry, option), option.optionId),
      },
    ];
  });
  const description = [name, canShowTarget ? target : 'Open the session for details.'];
  if (canShowTarget && canShowGrants && grantText) description.push(`Always allow saves ${grantText}.`);
  return { description: description.join(' · '), storedOrder: canShowTarget, hidden: !canShowTarget, actions };
}

export function describeGate(entry: ChatPermissionEntry, reply: ReplyFn, chatId: string) {
  const kind = gateKind(entry);
  const question = kind === 'question' ? simpleQuestion(entry.request.input.questions) : undefined;
  const { hidden, ...body }: GateBody =
    kind === 'tool'
      ? toolActions(entry, reply)
      : {
          hidden: !question,
          description:
            question?.question ?? (kind === 'plan' ? 'Review the plan in its session.' : 'Answer in the session.'),
          actions:
            question?.options.map(({ label }) => ({
              id: label,
              label: visibleLine(label),
              run: () =>
                reply(
                  buildAskUserQuestionResponse(
                    entry,
                    { [answerKey(question)]: label },
                    { [answerKey(question)]: { options: [label] } },
                  ),
                ),
            })) ?? [],
        };
  const open: Action = {
    id: 'open-session',
    label: 'Open session',
    main: hidden,
    run: () => {
      openSessionById(chatId);
    },
  };
  return {
    ...body,
    asks: kind,
    title: gateKinds[kind],
    actions: hidden ? [open, ...body.actions] : [...body.actions, open],
  };
}

/** A request's text and buttons, drawn in the description slot of its sonner toast. */
export function RequestToastBody({ request, queued = false }: { request: RequestToast; queued?: boolean }) {
  return (
    <div data-request-key={request.key} className="flex flex-col gap-1.5">
      <p
        className={cn('wrap-anywhere', request.storedOrder && 'stored-order font-mono text-xs whitespace-pre-wrap')}
        dir={request.storedOrder ? 'ltr' : 'auto'}
      >
        {request.description}
      </p>
      <RequestToastActions request={request} queued={queued} />
    </div>
  );
}

interface QueueProps {
  current: RequestToast;
  expanded: boolean;
  toggle: () => void;
  requests: readonly RequestToast[];
  select: (key: string) => void;
}

export function RequestGroupBody({ requests, select, current, expanded, toggle }: QueueProps) {
  const open = current.actions.find((item) => item.id === 'open-session');
  if (!requests.length) return null;
  return (
    <div className="mt-2 border-t border-current/20 pt-1.5">
      <div className="flex items-center justify-between" data-request-actions="">
        <Hint label={requestSummary(requests.map((item) => item.asks))}>
          <button
            type="button"
            aria-expanded={expanded}
            data-testid="request-toast-waiting"
            className="flex items-center gap-1 py-1 focus-visible:focus-line"
            onClick={toggle}
          >
            {requests.length} more waiting
            <ChevronDown aria-hidden className={cn('size-3', !expanded && '-rotate-90')} />
          </button>
        </Hint>
        {open && (
          <button
            type="button"
            data-testid="request-toast-open-session"
            data-button=""
            data-cancel={open.main ? undefined : ''}
            onClick={open.run}
          >
            {open.label}
          </button>
        )}
      </div>
      {expanded && <WaitingList requests={requests} select={select} />}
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
        .filter((action) => !queued || action.id !== 'open-session')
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

function WaitingList({ requests, select }: Pick<QueueProps, 'requests' | 'select'>) {
  return (
    <div className="max-h-[32vh] overflow-auto">
      {requests.map((item) => (
        <button
          key={item.key}
          type="button"
          data-testid={`request-toast-pick-${item.key}`}
          className="flex w-full items-center gap-2 rounded-md p-1 text-start hover:bg-sidebar-accent focus-visible:focus-line-inset"
          onClick={() => select(item.key)}
        >
          <span className="min-w-0 flex-1">
            <FadeLabel>{item.session}</FadeLabel>
          </span>
          <span className="text-meta text-muted-foreground">
            {item.asks === 'worktree' ? item.title : gateWords[item.asks]}
          </span>
        </button>
      ))}
    </div>
  );
}
