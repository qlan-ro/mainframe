import type { ControlResponse, JsonRpcRequestId, RequestPermissionRequest } from '@qlan-ro/mainframe-types';
import { buildRichAnswer, requestIdFromRpcId, toPendingGate, type PendingGate } from './gate';
import type { ChatSessionClient, ChatSessionSink } from './session-types';

export class SessionGates {
  private active: PendingGate | null = null;
  private readonly rpcIds = new Map<string, JsonRpcRequestId>();
  private readonly answered = new Set<string>();
  private generation = -1;
  private client: ChatSessionClient | null = null;

  constructor(private readonly sink: ChatSessionSink) {}

  private scope(client: ChatSessionClient): void {
    if (client === this.client && client.connectionGeneration === this.generation) return;
    this.client = client;
    this.generation = client.connectionGeneration;
    this.rpcIds.clear();
    this.answered.clear();
  }

  receive(client: ChatSessionClient, id: JsonRpcRequestId, request: RequestPermissionRequest): void {
    this.scope(client);
    const gate = toPendingGate(id, request);
    if (this.answered.has(gate.request.requestId)) return;
    this.rpcIds.set(gate.request.requestId, id);
    this.active = gate;
    this.sink.setGate(gate);
  }

  resolve(client: ChatSessionClient, rpcId: string): void {
    this.scope(client);
    const mapped = [...this.rpcIds].find(([, value]) => String(value) === rpcId)?.[0];
    const id = mapped ?? requestIdFromRpcId(rpcId);
    this.rpcIds.delete(id);
    this.answered.add(id);
    if (this.active?.request.requestId !== id && String(this.active?.rpcId) !== rpcId) return;
    this.active = null;
    this.sink.setGate(null);
  }

  answer(client: ChatSessionClient, response: ControlResponse, optionId: string): void {
    this.scope(client);
    const id = response.requestId;
    const rpcId = this.rpcIds.get(id) ?? `gate-${id}`;
    client.respondPermission(rpcId, buildRichAnswer(optionId, response));
    this.rpcIds.delete(id);
    this.answered.add(id);
    if (this.active?.request.requestId !== id) return;
    this.active = null;
    this.sink.setGate(null);
  }
}
