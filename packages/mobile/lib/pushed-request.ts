import type * as Notifications from 'expo-notifications';
import type { ControlRequest } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { getPendingRequest } from './api';
import { pushTargetChatId } from './push-target';
import { notificationDecision, sendDecision } from './request-actions';
import { peekRequest } from './session-peek';
import { usePushedRequest, type PushedRequest } from '../store/pushed-request';

type Content = Pick<Notifications.NotificationContent, 'categoryIdentifier' | 'data' | 'body' | 'title'>;

const NAMELESS = 'An agent needs you';
/** The worker's words for a request. A proposal comes as the same type of notice and has no request behind it. */
const ASKS = /^(Wants to |Asks a question|Asks: |Has a plan )/;

function noticeRequest(content: Content): PushedRequest | null {
  const { data, title } = content;
  const body = content.body ?? '';
  const chatId = pushTargetChatId(data);
  if (!chatId || data?.type !== 'permission' || !ASKS.test(body)) return null;
  const allow = notificationDecision(content, 'allow-once');
  const command = allow?.command;
  return {
    chatId,
    requestId: typeof data.requestId === 'string' && data.requestId ? data.requestId : undefined,
    session: title && title !== NAMELESS ? title : undefined,
    kind: body.startsWith('Asks') ? 'question' : body.startsWith('Has a plan') ? 'plan' : 'permission',
    title: command ? 'Run a command' : body.replace(/^Asks: /, ''),
    command,
    text: [],
    allow,
    reject: notificationDecision(content, 'reject'),
    state: 'asks',
  };
}

const KINDS: Record<string, PushedRequest['kind']> = { AskUserQuestion: 'question', ExitPlanMode: 'plan' };

/** The worker knows more than fits a notice. Asking for something else by now, it takes no answer to the notice. */
function withDetails(request: PushedRequest, asked: ControlRequest): PushedRequest {
  const { text, options } = peekRequest(asked);
  const kind = KINDS[asked.toolName] ?? 'permission';
  const command = typeof asked.input.command === 'string' ? asked.input.command : undefined;
  const other = request.requestId
    ? request.requestId !== asked.requestId
    : kind !== request.kind || (request.command !== undefined && request.command !== command);
  const [first = '', ...more] = text;
  return {
    ...request,
    kind,
    options,
    command,
    title: command ? 'Run a command' : kind === 'question' ? first : other ? 'Needs your permission' : request.title,
    text: command || kind === 'question' ? more : text,
    ...(other && { allow: undefined, reject: undefined }),
  };
}

function change(asked: PushedRequest, next: (request: PushedRequest) => PushedRequest | null) {
  usePushedRequest.setState(({ request }) =>
    request && request.chatId === asked.chatId ? { request: next(request) } : { request },
  );
}

/** Shows at once what the notice said, before its session has loaded. */
export function rememberNotice(content: Content): void {
  usePushedRequest.setState({ request: noticeRequest(content) });
}

/** Call it with the session's worker in use. When it can't be asked, the notice's own words stay. */
export async function readPushedRequest(asked: PushedRequest): Promise<void> {
  const pending = await getPendingRequest(asked.chatId).catch(() => undefined);
  if (pending === undefined) return;
  change(asked, (request) => {
    if (request.state !== 'asks') return request;
    return pending ? withDetails(request, pending) : { ...request, state: 'answered' };
  });
}

export async function answerPushedRequest(asked: PushedRequest, action: 'allow' | 'reject'): Promise<void> {
  const decision = asked[action];
  if (!decision) return;
  const settle = (state: PushedRequest['state']) => change(asked, (request) => ({ ...request, state }));
  settle('sending');
  try {
    await sendDecision(decision);
    settle(action === 'allow' ? 'allowed' : 'rejected');
  } catch (error) {
    // The worker says 409 when the request is no longer the one it asked.
    settle(error instanceof ApiRequestError && error.status === 409 ? 'answered' : 'failed');
  }
}

/** The session is here: it shows the request itself, or the worker says whether it still waits. */
export function sessionShows(asked: PushedRequest, pending: boolean): void {
  const decided = asked.state === 'allowed' || asked.state === 'rejected';
  if (decided || (pending && asked.state !== 'sending' && asked.state !== 'answered')) change(asked, () => null);
  else if (asked.state === 'asks') void readPushedRequest(asked);
}
