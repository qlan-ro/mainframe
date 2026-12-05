import { opaqueTraceId } from './scroll-trace-rows';

type TraceEvents = {
  'run.started': [optimistic: number];
  'run.stopped': [];
  'send.ack': [queuePosition: number, steerRequested: number];
  'local.added': [id: string];
  'local.removed': [id: string];
  'turn.state': [id: string, running: number, live: number, open: number];
  'turn.explored': [id: string, steps: number];
  'history.tail': [replaced: number];
  'history.trim': [floor: string];
  'history.floor': [floor: string];
  'history.request': [];
};

export type TraceEventKind = keyof TraceEvents;
const listeners = new Set<{ chatId: () => string | undefined; note: (kind: TraceEventKind, detail: string) => void }>();

export function listenForTraceEvents(
  chatId: () => string | undefined,
  note: (kind: TraceEventKind, detail: string) => void,
) {
  const listener = { chatId, note };
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hasTraceEvents(chatId: string | undefined): boolean {
  if (!chatId) return false;
  for (const listener of listeners) if (listener.chatId() === chatId) return true;
  return false;
}

export function noteScrollTrace<K extends TraceEventKind>(
  chatId: string | undefined,
  kind: K,
  ...values: TraceEvents[K]
) {
  if (!chatId) return;
  for (const listener of listeners) {
    if (listener.chatId() !== chatId) continue;
    listener.note(
      kind,
      JSON.stringify(values.map((value) => (typeof value === 'string' ? opaqueTraceId(value) : value))),
    );
  }
}
