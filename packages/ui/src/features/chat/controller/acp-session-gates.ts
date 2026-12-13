/**
 * Gate tracking for `AcpSessionPlane`: which request each gate on screen
 * travels under (a permission request, or a question's form), and the answer
 * in that request's own terms. The plane keeps everything else.
 */
import { z } from 'zod';
import { FormElicitationMetaSchema, MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';
import type {
  ControlRequest,
  ControlResponse,
  FormElicitationRequest,
  JsonRpcRequestId,
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from '@qlan-ro/mainframe-types';
import { buildAcpRichAnswer } from '../gates/build-acp-permission-response';
import { buildAcpFormAnswer, type AcpQuestionForm } from '../gates/build-acp-form-answer';
import {
  requestIdFromRpcId,
  resolveGateControlRequest,
} from '@qlan-ro/mainframe-client-core/controller/synthesize-control-request';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpSessionClientPort } from './acp-session-attachment';

const GateMetaSchema = z.object({ controlRequest: z.record(z.string(), z.unknown()) }).loose();

type OpenGate = { rpcId: JsonRpcRequestId } & (
  { kind: 'permission'; options: PermissionOption[] } | { kind: 'form'; form: AcpQuestionForm }
);

export interface AcpGateTrackerHost {
  dispatch(event: ChatStateEvent): void;
  requireClient(): Pick<AcpSessionClientPort, 'respondPermission' | 'respondElicitation'>;
}

/** The offered option an answer stands for when the card picked none; never one that saves a rule. */
function impliedOption(options: PermissionOption[], behavior: ControlResponse['behavior']): string | undefined {
  const kinds = behavior === 'allow' ? ['allow_once'] : ['reject_once', 'reject_always'];
  return kinds.map((kind) => options.find((option) => option.kind === kind)).find(Boolean)?.optionId;
}

export class AcpGateTracker {
  /** ControlRequest.requestId → the request its gate traveled under. */
  private readonly open = new Map<string, OpenGate>();

  constructor(private readonly host: AcpGateTrackerHost) {}

  /**
   * `session/request_permission` → `ChatPermissionEntry`: the carried `ControlRequest`
   * (rich cards render it) plus the wire-level `options` (rendered verbatim, spec
   * decision 12). A missing/unparseable `_meta` — version-skewed daemon, or a
   * non-Mainframe ACP agent — synthesizes a stand-in `ControlRequest` rather than
   * dropping the gate: `options` alone is the presentation floor (spec decision 27).
   */
  handleGate(rpcId: JsonRpcRequestId, request: RequestPermissionRequest): void {
    const parsed = GateMetaSchema.safeParse(request._meta?.[MAINFRAME_META_NAMESPACE]);
    const carried = parsed.success ? (parsed.data.controlRequest as unknown as ControlRequest) : undefined;
    const { control, synthesized } = resolveGateControlRequest(rpcId, request, carried);
    if (synthesized) console.warn('[acp-session] gate has no usable controlRequest — rendering from options alone');
    this.show(control, { rpcId, kind: 'permission', options: request.options }, request.options, synthesized);
  }

  /** A question as a form: the question card renders the `ControlRequest` it carries. */
  handleForm(rpcId: JsonRpcRequestId, request: FormElicitationRequest): void {
    const meta = FormElicitationMetaSchema.safeParse(request._meta?.[MAINFRAME_META_NAMESPACE]);
    const control = meta.success ? (meta.data.controlRequest as unknown as ControlRequest) : undefined;
    if (!meta.success || typeof control?.requestId !== 'string' || control.requestId.length === 0) {
      console.warn('[acp-session] form carries no question to show — cancelling it');
      this.host.requireClient().respondElicitation(rpcId, { action: 'cancel' });
      return;
    }
    const form = { control, fields: meta.data.questionFields, properties: request.requestedSchema.properties };
    this.show(control, { rpcId, kind: 'form', form }, [], false);
  }

  /** The daemon withdrew the request: another client answered it, or the turn ended. */
  handleCancelled(rpcId: JsonRpcRequestId): void {
    const shown = [...this.open].find(([, gate]) => gate.rpcId === rpcId)?.[0];
    const requestId = shown ?? requestIdFromRpcId(rpcId);
    this.open.delete(requestId);
    this.host.dispatch({ type: 'permission.resolved', requestId });
  }

  /**
   * Answer a gate. A permission names the offered option the user clicked
   * (`selectedOptionId`), else the one-time option of the answer's effect,
   * with the rich `_mainframe.dev` answer refining it; a form answers with
   * its fields' content.
   */
  replyToPermission(response: ControlResponse, selectedOptionId?: string): void {
    const gate = this.open.get(response.requestId);
    this.open.delete(response.requestId);
    const client = this.host.requireClient();
    if (gate?.kind === 'form') client.respondElicitation(gate.rpcId, buildAcpFormAnswer(gate.form, response));
    else if (gate)
      client.respondPermission(gate.rpcId, this.permissionAnswer(gate.options, response, selectedOptionId));
    else console.warn('[acp-session] dropped an answer to a gate this session no longer holds');
    this.host.dispatch({ type: 'permission.resolved', requestId: response.requestId });
  }

  private permissionAnswer(
    options: PermissionOption[],
    response: ControlResponse,
    selectedOptionId: string | undefined,
  ): RequestPermissionResponse {
    const optionId = selectedOptionId ?? impliedOption(options, response.behavior);
    return optionId ? buildAcpRichAnswer(optionId, response) : { outcome: { outcome: 'cancelled' } };
  }

  private show(control: ControlRequest, gate: OpenGate, options: PermissionOption[], synthesized: boolean): void {
    this.open.set(control.requestId, gate);
    this.host.dispatch({
      type: 'permission.requested',
      requestId: control.requestId,
      request: control,
      options,
      synthesizedRequest: synthesized,
    });
  }
}
