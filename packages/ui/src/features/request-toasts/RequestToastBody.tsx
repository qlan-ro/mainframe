import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { answerKey } from '../chat/gates/answers';
import { buildAskUserQuestionResponse, buildOptionResponse } from '../chat/gates/build-control-response';
import type { ReplyFn } from '../chat/gates/gate-types';
import { grantLines, readSuggestions } from '../chat/gates/permission-grants';
import { visibleLine } from '../chat/gates/visible-text';
import { gateKind, gateKinds, simpleQuestion } from './request-model';

interface Action {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  disabled?: boolean;
}

export interface RequestToast {
  key: string;
  kind: 'gate' | 'worktree';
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
  allow_always: 'Allow always',
  reject_once: 'Deny',
};

function toolActions(entry: ChatPermissionEntry, reply: ReplyFn) {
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
    return [{ id: option.optionId, label, run: () => reply(buildOptionResponse(entry, option), option.optionId) }];
  });
  const description = [name, canShowTarget ? target : 'Open the session for details.'];
  if (canShowTarget && canShowGrants && grantText) description.push(`Allow always saves ${grantText}.`);
  return { description: description.join(' · '), storedOrder: canShowTarget, actions };
}

export function describeGate(entry: ChatPermissionEntry, reply: ReplyFn, chatId: string) {
  const kind = gateKind(entry);
  const question = kind === 'question' ? simpleQuestion(entry.request.input.questions) : undefined;
  const body =
    kind === 'tool'
      ? toolActions(entry, reply)
      : {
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
  return {
    ...body,
    title: gateKinds[kind],
    actions: [
      ...body.actions,
      {
        id: 'open-session',
        label: 'Open session',
        run: () => {
          openSessionById(chatId);
        },
      },
    ],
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
    <details>
      <summary
        ref={summary}
        data-testid="request-toast-session-group"
        className="cursor-pointer rounded-sm focus-visible:focus-line"
      >
        {requests.length} pending requests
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
      {request.actions.map((action, index) => (
        <button
          key={action.id}
          type="button"
          data-button=""
          data-cancel={index === 0 ? undefined : ''}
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
