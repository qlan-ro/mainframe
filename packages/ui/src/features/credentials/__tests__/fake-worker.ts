/** A worker with the credential routes, answering `fetch`, and the native side of the app. */
import { vi } from 'vitest';
import type {
  Credential,
  CredentialChange,
  CredentialGrant,
  CredentialRequest,
  CredentialRequestEnded,
  CredentialStatus,
  HostBridge,
} from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { setHostForTesting } from '@/lib/host';
import { useCredentialRequests } from '../requests';

export const credential = (fields: Partial<Credential> = {}): Credential => ({
  id: 'cred-1',
  name: 'Staging API',
  purpose: 'agent',
  hosts: ['api.example.com'],
  access: 'read',
  storedIn: 'keychain',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  lastUsedAt: null,
  ...fields,
});

export const request = (fields: Partial<CredentialRequest> = {}): CredentialRequest => ({
  id: 'req-1',
  nonce: '00',
  createdAt: Date.now(),
  expiresAt: Date.now() + 600_000,
  workerId: 'worker-1',
  action: 'rename',
  credential: {
    id: 'cred-1',
    name: 'Staging API',
    previousName: 'Old API',
    purpose: 'agent',
    hosts: ['api.example.com'],
    access: 'read',
  },
  value: 'none',
  valueFrom: null,
  storage: null,
  grant: null,
  newPublicKey: null,
  ...fields,
});

export const agentRequest = (id = 'req-agent') =>
  request({
    id,
    action: 'grant',
    grant: {
      grantee: { kind: 'bot', id: 'bot-1' },
      granteeName: 'Finch',
      projectId: 'project-1',
      projectName: 'Website',
      access: 'read',
      duration: 'chat',
      chatId: 'chat-1',
      delegated: false,
    },
  });

type Answer = { data?: unknown } | { code: string };

export class FakeWorker {
  status: CredentialStatus = {
    workerId: 'worker-1',
    storage: 'keychain',
    plaintextAllowed: false,
    plaintextEntries: 0,
    signingKey: { keyId: 'key', registeredAt: '' },
  };
  credentials: Credential[] = [];
  automations: unknown[] = [];
  grants: CredentialGrant[] = [];
  waiting: CredentialRequest[] = [];
  /** How an ended request answers: `request_used` or `request_expired`. */
  ended = new Map<string, string>();
  refuse: Record<string, string> = {};
  offline = false;
  calls: { method: string; path: string; body?: unknown }[] = [];

  end(id: string, code: string) {
    this.waiting = this.waiting.filter((r) => r.id !== id);
    this.ended.set(id, code);
  }

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.offline) throw new TypeError('Failed to fetch');
    const { pathname: path } = new URL(url);
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    this.calls.push({ method, path, body });
    const refused = this.refuse[`${method} ${path}`];
    const answer = refused ? { code: refused } : this.answer(method, path, body);
    if ('code' in answer)
      return Response.json({ success: false, code: answer.code, error: answer.code }, { status: 409 });
    return Response.json({ success: true, data: answer.data });
  };

  private answer(method: string, path: string, body: unknown): Answer {
    if (path === '/api/automations') return { data: this.automations };
    if (method === 'DELETE' && path.startsWith('/api/automation-credentials/')) {
      this.credentials = this.credentials.filter((c) => c.name !== path.split('/').pop());
      return {};
    }
    if (path === '/api/projects') return { data: [{ id: 'project-1', name: 'Website', path: '/w' }] };
    if (path === '/api/projects/project-1/bots') return { data: { bots: [{ id: 'bot-1', name: 'Finch' }] } };
    if (path === '/api/projects/mainframe-no-project/bots') return { data: { bots: [] } };
    if (path === '/api/chats/chat-1') return { data: { id: 'chat-1', title: 'Fix login' } };
    const [, , , ...rest] = path.split('/');
    const [first, second, third] = rest;
    if (first === 'status') return { data: this.status };
    if (first === 'plaintext') {
      this.status = { ...this.status, storage: (body as { accepted: boolean }).accepted ? 'plaintext' : 'unavailable' };
      return { data: this.status };
    }
    if (first === 'requests') return this.requests(method, second, body);
    if (!first) return { data: this.credentials };
    if (second === 'retry') return {};
    if (second === 'grants') {
      if (method === 'DELETE') this.grants = this.grants.filter((grant) => grant.id !== third);
      return { data: this.grants.filter((grant) => grant.credentialId === first) };
    }
    this.credentials = this.credentials.filter((c) => c.id !== first);
    return {};
  }

  private requests(method: string, id: string | undefined, body: unknown): Answer {
    if (method === 'POST') {
      const { change } = body as { change: CredentialChange };
      const made = request({ id: `req-${this.calls.length}`, action: change.action });
      if (change.action === 'create') made.credential = { ...made.credential!, name: change.name };
      if (change.action === 'grant') {
        const { grantee, access, duration, chatId = null } = change;
        made.grant = { ...agentRequest().grant!, grantee, access, duration, chatId };
      }
      this.waiting.push(made);
      return { data: made };
    }
    if (!id) return { data: [...this.waiting] };
    const found = this.waiting.find((r) => r.id === id);
    if (found && method === 'DELETE') this.end(id, 'request_used');
    return found ? { data: found } : { code: this.ended.get(id) ?? 'request_not_found' };
  }
}

export interface FakeApp {
  check: ReturnType<typeof vi.fn<(workerId: string) => Promise<void>>>;
  open: ReturnType<typeof vi.fn<(workerId: string, requestId: string) => Promise<void>>>;
  /** Fires what the approval window reports. */
  ended: (event: CredentialRequestEnded) => void;
}

/** Points the app at `worker`. `approval: false` is a build without the approval window. */
export function connect(worker: FakeWorker, { id = 'local', approval = true } = {}): FakeApp {
  setActiveDaemon({
    id,
    kind: id === 'local' ? 'local' : 'remote',
    label: 'Studio',
    baseUrl: 'http://127.0.0.1:1',
    token: null,
  });
  vi.stubGlobal('fetch', worker.fetch);
  useCredentialRequests.setState({ workerId: null, items: [] });
  const listeners = new Set<(event: CredentialRequestEnded) => void>();
  const check = vi.fn<(workerId: string) => Promise<void>>().mockResolvedValue();
  const open = vi.fn<(workerId: string, requestId: string) => Promise<void>>().mockResolvedValue();
  const credentialApproval: HostBridge['credentialApproval'] = {
    check,
    open,
    onEnded: async (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  setHostForTesting({ credentialApproval: approval ? credentialApproval : undefined } as HostBridge);
  return { check, open, ended: (event) => listeners.forEach((listener) => listener(event)) };
}
