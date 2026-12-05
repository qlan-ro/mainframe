/**
 * Permission-gate plumbing for the facade: the `ControlRequest` a
 * `session/request_permission` carries in `_meta["_mainframe.dev"]`, a
 * stand-in when it is missing (a version-skewed daemon or a non-Mainframe
 * ACP agent — the adapter-supplied `options` are the presentation floor),
 * the offered option a behavior maps to, and the rich answer envelope.
 */
import type {
  ControlRequest,
  ControlResponse,
  JsonRpcRequestId,
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';

import { sourceToolCallId } from './parse-item-meta';

export interface PendingGate {
  rpcId: JsonRpcRequestId;
  itemId?: string;
  request: ControlRequest;
  options: PermissionOption[];
  /** No usable `controlRequest` arrived; the rich Plan/Question cards have nothing to read. */
  synthesized: boolean;
}

const GATE_ID_PREFIX = 'gate-';

/** Strips the `gate-{requestId}` wrapper the daemon applies to gate rpc ids. */
export function requestIdFromRpcId(rpcId: JsonRpcRequestId): string {
  const raw = String(rpcId);
  return raw.startsWith(GATE_ID_PREFIX) ? raw.slice(GATE_ID_PREFIX.length) : raw;
}

function carriedControlRequest(request: RequestPermissionRequest): ControlRequest | undefined {
  const ns = request._meta?.[MAINFRAME_META_NAMESPACE];
  if (typeof ns !== 'object' || ns === null) return undefined;
  const carried = (ns as { controlRequest?: unknown }).controlRequest;
  if (typeof carried !== 'object' || carried === null) return undefined;
  const control = carried as ControlRequest;
  return typeof control.requestId === 'string' && control.requestId.length > 0 ? control : undefined;
}

function subjectToolCall(request: RequestPermissionRequest) {
  return request.subject?.type === 'tool_call' ? request.subject.toolCall : undefined;
}

function synthesizeControlRequest(
  rpcId: JsonRpcRequestId,
  toolCall: ReturnType<typeof subjectToolCall>,
): ControlRequest {
  const requestId = requestIdFromRpcId(rpcId);
  return {
    requestId,
    toolName: toolCall?.title ?? '(unknown tool)',
    toolUseId: sourceToolCallId(toolCall?._meta) ?? toolCall?.toolCallId ?? requestId,
    input: {},
    suggestions: [],
  };
}

export function toPendingGate(rpcId: JsonRpcRequestId, request: RequestPermissionRequest): PendingGate {
  const carried = carriedControlRequest(request);
  const toolCall = subjectToolCall(request);
  return {
    rpcId,
    itemId: toolCall?.toolCallId,
    request: carried ?? synthesizeControlRequest(rpcId, toolCall),
    options: request.options,
    synthesized: carried === undefined,
  };
}

const ALLOW_KINDS = ['allow_once', 'allow_always'];
const REJECT_KINDS = ['reject_once', 'reject_always'];

/**
 * The offered option a behavior-shaped answer names in its plain half. The
 * daemon prefers the rich `controlResponse` either way; this keeps the
 * plain half truthful and lets an offered `allow_always` carry its scope.
 */
export function pickOptionId(options: readonly PermissionOption[], behavior: 'allow' | 'deny', always = false): string {
  if (behavior === 'deny') {
    return options.find((o) => REJECT_KINDS.includes(o.kind))?.optionId ?? 'reject-once';
  }
  const alwaysOption = always ? options.find((o) => o.kind === 'allow_always') : undefined;
  if (alwaysOption) return alwaysOption.optionId;
  return options.find((o) => ALLOW_KINDS.includes(o.kind))?.optionId ?? 'allow-once';
}

export function buildRichAnswer(optionId: string, controlResponse: ControlResponse): RequestPermissionResponse {
  return {
    outcome: { outcome: 'selected', optionId },
    _meta: { [MAINFRAME_META_NAMESPACE]: { controlResponse } },
  };
}
