import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { answerKey } from '../chat/gates/answers';
import { buildAskUserQuestionResponse, buildOptionResponse } from '../chat/gates/build-control-response';
import type { ReplyFn } from '../chat/gates/gate-types';
import { grantLines, readSuggestions } from '../chat/gates/permission-grants';
import { visibleLine } from '../chat/gates/visible-text';
import { gateKind, gateKinds, requestSummary, simpleQuestion, type RequestKind } from './request-model';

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

function toolActions(entry: ChatPermissionEntry, reply: ReplyFn): GateBody {
  const { input, suggestions } = entry.request;
  const args = Object.entries(input);
  const target = args
    .map(([key, value]) => {
      const shown = typeof value === 'string' ? visibleLine(value) : '';
      return args.length > 1 ? `${key}: ${shown}` : shown;
    })
    .join(' · ');
  const name = visibleLine(entry.request.toolName);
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
  const grants = grantLines(updates).map(({ verb, subject, where }) => visibleLine(`${verb} ${subject} ${where}`));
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
export function RequestToastBody({ request, heading = false }: { request: RequestToast; heading?: boolean }) {
  return (
    <div data-request-key={request.key} className="flex flex-col gap-1.5">
      {heading && <p className="font-medium text-popover-foreground wrap-anywhere">{request.title}</p>}
      <p
        className={cn('wrap-anywhere', request.storedOrder && 'stored-order font-mono text-xs whitespace-pre-wrap')}
        dir={request.storedOrder ? 'ltr' : 'auto'}
      >
        {request.description}
      </p>
      <RequestToastActions request={request} />
    </div>
  );
}

/** Several requests from one session in one toast, folded behind a summary. */
export function RequestGroupBody({
  requests,
  claimFocus,
}: {
  requests: readonly RequestToast[];
  claimFocus: () => boolean;
}) {
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    if (claimFocus()) summary.current?.focus();
  }, [claimFocus]);
  return (
    <details className="group/requests">
      <summary
        ref={summary}
        data-testid="request-toast-session-group"
        className="flex cursor-pointer list-none items-center gap-1 rounded-sm focus-visible:focus-line [&::-webkit-details-marker]:hidden"
      >
        {requestSummary(requests.map((request) => request.asks))}
        <ChevronRight aria-hidden className="size-3.5 shrink-0 group-open/requests:rotate-90" />
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        {requests.map((request) => (
          <RequestToastBody key={request.key} request={request} heading />
        ))}
      </div>
    </details>
  );
}

function RequestToastActions({ request }: { request: RequestToast }) {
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
        mfToast.error('Could not send your answer', {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      setAnswering(false);
    }
  }

  return (
    <div data-request-actions="" className="flex flex-wrap justify-end gap-1.5">
      {request.actions.map((action) => (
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
