import { useCallback, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import type { ChatPermissionEntry } from '../chat/controller/chat-thread-state';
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
                    { [question.question]: label },
                    {
                      [question.question]: { options: [label] },
                    },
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

interface RequestToastCardProps {
  request: RequestToast;
  onFocusedDetach?: (key: string) => void;
}

export function RequestToastCard({ request, onFocusedDetach }: RequestToastCardProps) {
  const { key } = request;
  const trackFocus = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !onFocusedDetach) return;
      return () => {
        if (node.contains(node.ownerDocument.activeElement)) onFocusedDetach(key);
      };
    },
    [key, onFocusedDetach],
  );
  const titleId = useId();

  return (
    <article
      ref={trackFocus}
      aria-labelledby={titleId}
      className="rounded-lg bg-tooltip p-3 text-tooltip-foreground shadow-md"
    >
      <h2 id={titleId} className="text-sm font-medium wrap-anywhere">
        {request.title} · {request.session}
      </h2>
      <p
        className={
          request.storedOrder
            ? 'stored-order mt-1 font-mono text-xs wrap-anywhere whitespace-pre-wrap'
            : 'mt-1 text-xs wrap-anywhere'
        }
        dir={request.storedOrder ? 'ltr' : 'auto'}
      >
        {request.description}
      </p>
      <RequestToastActions request={request} />
    </article>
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
    <div className="mt-2 flex flex-wrap gap-1.5">
      {request.actions.map((action) => (
        <Button
          key={action.id}
          type="button"
          size="sm"
          variant="ghost"
          className="h-auto min-h-7 max-w-full border border-current/30 whitespace-normal wrap-anywhere hover:bg-white/15 hover:text-inherit dark:hover:bg-black/10"
          disabled={action.disabled || (answering && action.id !== 'open-session')}
          onClick={() => void invoke(action)}
          data-testid={`request-toast-${action.id}`}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}
