import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';

const ok = (data: unknown) => ({ status: 200, body: { success: true, data } });
const chatRecord = (id: string, permissionMode: string) => ({
  id,
  adapterId: 'claude',
  projectId: 'garden',
  permissionMode,
  temporary: false,
  noProject: false,
  status: 'active',
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z',
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
});
type Frame = { id: number; method: string; params: Record<string, unknown> };

/** One worker with Claude: its saved provider default, its sessions, and the mode each prompt ran in. */
export const claudeWorker = {
  defaultMode: 'default',
  defaultPlanMode: 'false',
  /** Closes the connection on the next prompt instead of taking it. */
  dropNextPrompt: false,
  /** Takes the next prompt, and closes the connection before it is answered. */
  loseNextAnswer: false,
  /** Runs as a prompt is taken, before its answer. */
  onPrompt: () => {},
  keys: new Map<string, string>(),
  sessions: new Map<string, string>(),
  plans: new Map<string, boolean>(),
  /** Connections and frames on their way. */
  underway: 0,
  ran: [] as { sessionId: string; mode: string; plan: boolean }[],

  reset() {
    Object.assign(this, { defaultMode: 'default', defaultPlanMode: 'false', dropNextPrompt: false, ran: [] });
    this.loseNextAnswer = false;
    this.onPrompt = () => {};
    this.forgetSessions();
    this.plans.clear();
  },

  forgetSessions() {
    this.sessions.clear();
    this.keys.clear();
  },

  rest(path: string) {
    if (path === '/api/settings/providers')
      return ok({ claude: { defaultMode: this.defaultMode, defaultPlanMode: this.defaultPlanMode } });
    if (path === '/api/settings/general') return ok({ ...GENERAL_DEFAULTS, defaultAdapterId: 'claude' });
    if (path === '/api/projects')
      return ok([{ id: 'garden', name: 'Garden', path: '/repo', createdAt: '', lastOpenedAt: '' }]);
    if (path === '/api/adapters')
      return ok([
        {
          id: 'claude',
          name: 'Claude',
          installed: true,
          models: [{ id: 'opus', label: 'Opus' }],
          capabilities: { planMode: true },
        },
      ]);
    const id = path.split('/').pop()!;
    const mode = this.sessions.get(id);
    const started = this.ran.some(({ sessionId }) => sessionId === id);
    if (path.startsWith('/api/chats/') && mode)
      return ok({ ...chatRecord(id, mode), ...(started && { title: 'Remove the old logs' }) });
    if (path === '/api/chats' || path === '/api/commands' || /\/(skills|agents)$/.test(path)) return ok([]);
    return { status: 404, body: { success: false, error: 'Not found' } };
  },

  /** `configOptions` as session_config lists them; only the mode and plan matter here. */
  options(sessionId: string) {
    const options = ['default', 'acceptEdits', 'yolo'].map((value) => ({ value, name: value }));
    const currentValue = this.sessions.get(sessionId)!;
    return [
      { configId: 'mode', name: 'Mode', type: 'select', category: 'mode', currentValue, options },
      { configId: 'plan', name: 'Plan', type: 'boolean', category: 'mode', currentValue: this.plans.get(sessionId)! },
    ];
  },

  /** The ACP socket: `undefined` hangs up without an answer. */
  acp({ method, params }: Frame): object | undefined {
    const sessionId = params?.sessionId as string;
    if (method === 'initialize') {
      const prompt = { delivery: [], attachmentIds: true, turnContext: true, fileReference: true };
      const capabilities = { session: { prompt: { _meta: { '_mainframe.dev': prompt } } } };
      return { protocolVersion: 2, info: { name: 'mainframe', version: '1' }, capabilities };
    }
    if (method === 'session/new') {
      // create.rs `with_defaults`: a request without a mode gets the provider default saved now.
      const id = `session-${this.sessions.size + 1}`;
      const meta = (params._meta as Record<string, { permissionMode?: string }>)['_mainframe.dev'];
      this.sessions.set(id, meta?.permissionMode ?? this.defaultMode);
      this.plans.set(id, this.defaultPlanMode === 'true');
      return { sessionId: id, configOptions: this.options(id) };
    }
    if (method === 'session/resume') return { configOptions: this.options(sessionId) };
    if (method === 'session/set_config_option') {
      if (params.configId === 'mode') this.sessions.set(sessionId, params.value as string);
      if (params.configId === 'plan') this.plans.set(sessionId, params.value as boolean);
      return { configOptions: this.options(sessionId) };
    }
    if (method !== 'session/prompt') throw new Error(`Unexpected ${method}`);
    if (this.dropNextPrompt) {
      this.dropNextPrompt = false;
      return undefined;
    }
    const key = `${sessionId} ${params.idempotencyKey as string}`;
    if (!this.keys.has(key)) {
      this.ran.push({ sessionId, mode: this.sessions.get(sessionId)!, plan: this.plans.get(sessionId)! });
      this.keys.set(key, `message-${this.ran.length}`);
    }
    this.onPrompt();
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      return undefined;
    }
    return { messageId: this.keys.get(key)! };
  },
};

function soon(deliver: () => void) {
  claudeWorker.underway += 1;
  setTimeout(() => {
    claudeWorker.underway -= 1;
    deliver();
  }, 1);
}

/** Both of the worker's sockets: events, and ACP under `/acp/`. */
export class WorkerSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  readyState = WorkerSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    super();
    soon(() => {
      this.readyState = WorkerSocket.OPEN;
      this.onopen?.();
    });
  }
  send(data: string) {
    const frame = JSON.parse(data) as Frame & { type?: string; chatId?: string };
    if (!this.url.includes('/acp/')) {
      if (frame.type === 'subscribe') this.receive({ type: 'subscribe:ack', chatId: frame.chatId });
      return;
    }
    const result = claudeWorker.acp(frame);
    if (result) this.receive({ jsonrpc: '2.0', id: frame.id, result });
    else soon(() => this.close());
  }
  receive(frame: object) {
    soon(() => this.readyState === WorkerSocket.OPEN && this.onmessage?.({ data: JSON.stringify(frame) }));
  }
  close() {
    if (this.readyState === WorkerSocket.CLOSED) return;
    this.readyState = WorkerSocket.CLOSED;
    this.onclose?.();
    this.dispatchEvent(new Event('close'));
  }
}
