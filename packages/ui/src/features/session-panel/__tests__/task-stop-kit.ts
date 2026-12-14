/**
 * The facade connection a task's Stop goes out on, over a fake socket. A test file mocks
 * `@/lib/daemon/acp-clients` with this module, then announces on it what the daemon would.
 */
import { connectedClient, setupClient, type FakeSocket } from '@/lib/daemon/__tests__/acp-client-test-kit';
import type { AcpFacadeClient } from '@/lib/daemon/acp-client';

const mf = (fields: object) => ({ '_mainframe.dev': fields });

/** The session a background agent launched by `toolUseId` runs as. */
export const childOf = (chatId: string, toolUseId: string) => `${chatId}/agent/${toolUseId}`;

let client: AcpFacadeClient = setupClient().client;

export const getAcpFacadeClient = (): AcpFacadeClient => client;

/** A new client that never connected: it can stop nothing. */
export function resetAcpFacadeClients(): void {
  client.disconnect();
  client = setupClient().client;
}

export class TaskStopConnection {
  constructor(readonly socket: FakeSocket) {}

  update(sessionId: string, update: object): void {
    this.socket.receive({ method: 'session/update', params: { sessionId, update } });
  }

  /** A background agent: its launch, the child the launch names, and the child's `cancel`. */
  agent(chatId: string, toolUseId: string): void {
    const call = `tool:${toolUseId}`;
    const sessionId = childOf(chatId, toolUseId);
    const launch = mf({ created: true, subagent: true, sourceToolCallId: toolUseId });
    this.update(chatId, {
      sessionUpdate: 'tool_call_update',
      toolCallId: call,
      title: 'Agent',
      status: 'completed',
      _meta: launch,
    });
    this.update(chatId, { sessionUpdate: 'subagent_update', sessionId, title: 'Agent', state: { state: 'running' } });
    this.update(chatId, {
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: call,
      content: { type: 'session', sessionId },
    });
    this.update(chatId, { sessionUpdate: 'subagent_update', sessionId, capabilities: { cancel: {} } });
  }

  /** The child goes idle: cancelled, unless it ended on its own first. */
  agentIdle(chatId: string, toolUseId: string, stopReason = 'cancelled'): void {
    const state = { state: 'idle', stopReason };
    this.update(chatId, { sessionUpdate: 'subagent_update', sessionId: childOf(chatId, toolUseId), state });
  }

  /** A task the daemon shows as a tool call marked with its id: a workflow, or an agent whose child it can't name. */
  task(chatId: string, taskId: string, kind = 'workflow'): void {
    const marker = mf({ created: true, backgroundTask: { taskId, kind } });
    const call = { toolCallId: `task:${taskId}`, title: taskId, status: 'in_progress', capabilities: { cancel: {} } };
    this.update(chatId, { sessionUpdate: 'tool_call_update', ...call, _meta: marker });
  }

  taskEnd(chatId: string, taskId: string, status = 'cancelled'): void {
    this.update(chatId, {
      sessionUpdate: 'tool_call_update',
      toolCallId: `task:${taskId}`,
      status,
      capabilities: null,
    });
  }

  /** Every cancel sent, request or notification. */
  cancels(): { method: string; params: unknown }[] {
    return this.socket.sent.flatMap((frame) => {
      const { method, params } = frame as { method?: string; params?: unknown };
      return method?.endsWith('cancel') ? [{ method, params }] : [];
    });
  }

  /** Answers the newest cancel request: accepted, or refused as the daemon refuses an item it can't cancel. */
  answer(refusal?: string): void {
    const { id } = this.socket.sent.filter((frame) => frame.id !== undefined).pop()!;
    this.socket.receive({ id, ...(refusal ? { error: { code: -32602, message: refusal } } : { result: {} }) });
  }
}

/** Replaces the client with one connected, which nothing was announced on yet. */
export async function connectTaskStops(): Promise<TaskStopConnection> {
  client.disconnect();
  const connected = await connectedClient();
  client = connected.client;
  connected.socket.sent.length = 0;
  return new TaskStopConnection(connected.socket);
}
