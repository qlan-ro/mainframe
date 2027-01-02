import type { SessionUpdate } from '@qlan-ro/mainframe-types';

type Frame = { id?: number; method: string; params?: Record<string, unknown> };
interface Cursor {
  type: string;
  epoch?: string;
  revision?: number;
}

const NAMESPACE = '_mainframe.dev';

const message = (sessionUpdate: 'agent_message' | 'user_message') => {
  return (messageId: string, text: string, meta?: object): SessionUpdate => ({
    sessionUpdate,
    messageId,
    content: [{ type: 'text', text }],
    ...(meta && { _meta: { [NAMESPACE]: meta } }),
  });
};
export const agent = message('agent_message');
export const user = message('user_message');
export const more = (messageId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  messageId,
  content: { type: 'text', text },
});
export const state = (name: 'idle' | 'running' | 'requires_action'): SessionUpdate =>
  ({ sessionUpdate: 'state_update', state: name }) as SessionUpdate;

/**
 * One chat on a worker, at the far end of the phone's WebSocket. It follows the daemon's resume rules:
 * a cursor comes only with a resume that asks for history, and one of an older epoch gets everything.
 */
export class FakeWorker {
  online = true;
  lines: FakeSocket[] = [];
  dialled: string[] = [];
  /** The folder of each resume. */
  cwds: unknown[] = [];
  prompts: Record<string, unknown>[] = [];
  cancelled = 0;
  /** Queues prompts behind the running turn: they are answered once `release` inserts them. */
  busy = false;
  private readonly queued: (() => void)[] = [];
  /** Runs once, after the next resume was worked out and before its reply. */
  beforeReply: (() => void) | null = null;
  /** What the phone answered to the worker's own requests. */
  answers: unknown[] = [];
  private epoch = 'e1';
  private inserted = 0;
  private log: { revision: number; update: SessionUpdate }[] = [];
  private now = state('idle');
  /** Set by a resync: a line hears nothing until it resumes. */
  private readonly silent = new Set<FakeSocket>();

  constructor(readonly chatId: string) {}

  /** Records what happened in the chat and tells whoever is attached. */
  emit(...updates: SessionUpdate[]): void {
    for (const update of updates) {
      if (update.sessionUpdate === 'state_update') this.now = update;
      else this.log.push({ revision: this.log.length + 1, update });
      for (const line of this.attached()) {
        this.update(line, update);
        line.notify(`${NAMESPACE}/cursor`, { sessionId: this.chatId, ...this.boundary() });
      }
    }
  }

  emitElsewhere(sessionId: string, update: SessionUpdate): void {
    for (const line of this.lines) line.notify('session/update', { sessionId, update });
  }

  /** Asks for permission to use a tool. */
  ask(id: number, title: string): void {
    const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }];
    const params = { sessionId: this.chatId, title, options };
    for (const line of this.attached()) line.receive({ id, method: 'session/request_permission', params });
  }

  /** The daemon lost its view of the chat: every cursor is void and every line silent until it resumes. */
  resync(): void {
    this.epoch += '+';
    for (const line of this.attached()) {
      this.silent.add(line);
      line.notify(`${NAMESPACE}/resync`, { sessionId: this.chatId });
    }
  }

  hangUp(): void {
    for (const line of [...this.lines]) line.close();
  }

  /** The network drops every frame, and nobody closes the line. */
  goQuiet(): void {
    for (const line of this.lines) line.stall();
  }

  read(line: FakeSocket, { id, method, params }: Frame): void {
    if (!method) return void this.answers.push(params);
    if (method === 'initialize') {
      const prompt = { delivery: [], attachmentIds: true, turnContext: true, fileReference: true };
      const capabilities = {
        _meta: { [NAMESPACE]: { revisionCursors: true, heartbeatIntervalMs: 60_000 } },
        session: { prompt: { _meta: { [NAMESPACE]: prompt } } },
      };
      line.receive({ id, result: { protocolVersion: 2, info: { name: 'worker', version: '1' }, capabilities } });
    }
    if (method === 'session/resume') this.cwds.push(params?.cwd);
    if (method === 'session/resume') this.resume(line, id!, params?.replayFrom as Cursor | undefined);
    if (method === 'session/cancel') this.cancelled++;
    if (method === 'session/prompt') {
      this.prompts.push(params!);
      const insert = () => this.insert(line, id!, params!);
      if (this.busy) this.queued.push(insert);
      else insert();
    }
  }

  /** The running turn is over: what waited behind it goes in. */
  release(): void {
    this.busy = false;
    for (const insert of this.queued.splice(0)) insert();
  }

  /** As the daemon names them: the message by its item, and its row in the transcript by the container. */
  typed(text: string): string {
    const containerId = `sent-${++this.inserted}`;
    const messageId = `message:0:top:${containerId}`;
    this.emit(user(messageId, text, { containerId }), state('running'));
    return messageId;
  }

  private insert(line: FakeSocket, id: number, params: Record<string, unknown>): void {
    line.receive({ id, result: { messageId: this.typed((params.prompt as { text: string }[])[0]!.text) } });
  }

  private resume(line: FakeSocket, id: number, from: Cursor | undefined): void {
    this.silent.delete(line);
    line.attached = true;
    const known = from?.epoch === this.epoch;
    const news = from ? this.log.filter(({ revision }) => !known || revision > from.revision!) : [];
    for (const { update } of news) this.update(line, update);
    this.update(line, this.now);
    const meta = { ...(from && { cursor: this.boundary() }), ...(from?.epoch && !known && { fullReplay: true }) };
    const { beforeReply } = this;
    this.beforeReply = null;
    beforeReply?.();
    line.receive({ id, result: { _meta: { [NAMESPACE]: meta } } });
  }

  private boundary = () => ({ epoch: this.epoch, revision: this.log.length });
  private attached = () => this.lines.filter((line) => line.attached && !this.silent.has(line));
  private update(line: FakeSocket, update: SessionUpdate): void {
    line.notify('session/update', { sessionId: this.chatId, update });
  }
}

let worker: FakeWorker;
export const answerCallsWith = (next: FakeWorker) => void (worker = next);

/** The network edge: a WebSocket that reaches the fake worker while it is online. */
export class FakeSocket extends EventTarget {
  attached = false;
  private open = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;

  constructor(url: string) {
    super();
    worker.dialled.push(url);
    setTimeout(() => {
      if (!worker.online) return this.end();
      this.open = true;
      worker.lines.push(this);
      this.onopen?.();
    }, 1);
  }

  send(data: string): void {
    const frame = JSON.parse(data) as Frame & { result?: unknown; error?: unknown };
    worker.read(this, frame.method ? frame : { method: '', params: (frame.error ?? frame.result) as never });
  }
  receive(frame: object): void {
    if (this.open) this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', ...frame }) });
  }
  notify(method: string, params: object): void {
    this.receive({ method, params });
  }
  stall(): void {
    this.open = false;
    this.attached = false;
  }
  close(): void {
    if (worker.lines.includes(this)) this.end();
  }
  private end(): void {
    this.open = false;
    worker.lines = worker.lines.filter((line) => line !== this);
    this.onclose?.();
    this.dispatchEvent(new Event('close'));
  }
}
