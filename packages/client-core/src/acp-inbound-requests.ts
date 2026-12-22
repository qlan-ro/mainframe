/**
 * Requests the daemon sends this client: a permission request, and a form
 * (`elicitation/create`) where this client advertised form support. Each is
 * answered once: by the user, by the daemon withdrawing it
 * (`$/cancel_request`), or with an error for a request this client cannot take.
 */
import {
  CancelRequestNotificationSchema,
  ErrorCodes,
  FormElicitationRequestSchema,
  RequestPermissionRequestSchema,
  type CreateElicitationResponse,
  type FormElicitationRequest,
  type JsonRpcRequest,
  type JsonRpcRequestId,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from '@qlan-ro/mainframe-types';
import type { AcpReplayRuntime } from './acp-runtime';
import { parseOrWarn, type ParseableSchema } from './acp-update-fanout';

export type PermissionRequestListener = (id: JsonRpcRequestId, request: RequestPermissionRequest) => void;
export type ElicitationRequestListener = (id: JsonRpcRequestId, request: FormElicitationRequest) => void;
/** Dismiss an unanswered request when the daemon withdraws it or its connection no longer owns it. */
export type RequestCancelledListener = (sessionId: string, id: JsonRpcRequestId) => void;

export type InboundMethod = 'session/request_permission' | 'elicitation/create';

export interface InboundReplies {
  result(id: JsonRpcRequestId, result: unknown): void;
  error(id: JsonRpcRequestId, code: number, message: string): void;
}

const WITHDRAWN: Record<InboundMethod, RequestPermissionResponse | CreateElicitationResponse> = {
  'session/request_permission': { outcome: { outcome: 'cancelled' } },
  'elicitation/create': { action: 'cancel' },
};

interface OpenRequest {
  method: InboundMethod;
  sessionId: string;
}

function subscribe<L>(listeners: Set<L>, listener: L): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export class AcpInboundRequests {
  private readonly open = new Map<JsonRpcRequestId, OpenRequest>();
  private readonly permission = new Set<PermissionRequestListener>();
  private readonly elicitation = new Set<ElicitationRequestListener>();
  private readonly cancelled = new Set<RequestCancelledListener>();

  constructor(
    private readonly runtime: AcpReplayRuntime,
    private readonly replies: InboundReplies,
    private readonly forms: boolean,
  ) {}

  onPermissionRequest(listener: PermissionRequestListener): () => void {
    return subscribe(this.permission, listener);
  }

  /** Only on a client that advertised form support; any other gets none. */
  onElicitationRequest(listener: ElicitationRequestListener): () => void {
    return subscribe(this.elicitation, listener);
  }

  onRequestCancelled(listener: RequestCancelledListener): () => void {
    return subscribe(this.cancelled, listener);
  }

  handleRequest(request: JsonRpcRequest): void {
    const id = request.id;
    if (id == null) return;
    if (request.method === 'session/request_permission') {
      this.receive(id, request, RequestPermissionRequestSchema, this.permission);
    } else if (request.method === 'elicitation/create' && this.forms) {
      this.receive(id, request, FormElicitationRequestSchema, this.elicitation);
    } else {
      this.replies.error(id, ErrorCodes.METHOD_NOT_FOUND, `${request.method} is not supported`);
    }
  }

  /** `$/cancel_request`: an open request is answered as cancelled, an answered or unknown one ignored. */
  handleCancel(params: unknown): void {
    const parsed = parseOrWarn(CancelRequestNotificationSchema, params, '$/cancel_request', this.runtime);
    const open = parsed && this.open.get(parsed.requestId);
    if (!parsed || !open) return;
    this.open.delete(parsed.requestId);
    this.replies.result(parsed.requestId, WITHDRAWN[open.method]);
    this.cancelled.forEach((listener) => listener(open.sessionId, parsed.requestId));
  }

  /** Whether the user's answer to `id` may go out: false once it was answered or withdrawn. */
  take(id: JsonRpcRequestId, method: InboundMethod): boolean {
    if (this.open.get(id)?.method !== method) {
      this.runtime.warn(`[acp-client] dropped an answer to a closed ${method}`);
      return false;
    }
    this.open.delete(id);
    return true;
  }

  /** Losing the subscription dismisses the card locally without denying the request on other devices. */
  dismiss(matches: (sessionId: string) => boolean = () => true): void {
    for (const [id, { sessionId }] of this.open) {
      if (!matches(sessionId)) continue;
      this.open.delete(id);
      this.cancelled.forEach((listener) => listener(sessionId, id));
    }
  }

  private receive<T extends { sessionId: string }>(
    id: JsonRpcRequestId,
    request: JsonRpcRequest,
    schema: ParseableSchema<T>,
    listeners: Set<(id: JsonRpcRequestId, request: T) => void>,
  ): void {
    const method = request.method as InboundMethod;
    const parsed = parseOrWarn(schema, request.params, method, this.runtime);
    // An unanswered request would leave the turn waiting; the daemon reads an error as a deny.
    if (!parsed) return this.replies.error(id, ErrorCodes.INVALID_PARAMS, `invalid params for ${method}`);
    this.open.set(id, { method, sessionId: parsed.sessionId });
    listeners.forEach((listener) => listener(id, parsed));
  }
}
