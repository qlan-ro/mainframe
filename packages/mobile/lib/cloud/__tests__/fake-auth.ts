export const CLOUD = 'https://cloud.example';
/** The only part of an invitation link that Cloud may see. */
export const CLOUD_LINK = `mainframe://invite#${'c'.repeat(42)}-`;
export const SECRET = `${'s'.repeat(42)}_`;
export const LINK = `${CLOUD_LINK}.${SECRET}`;

type Body = Record<string, unknown>;
type Poll = 'pending' | 'slow_down' | 'unavailable' | 'offline' | 'access_denied' | 'expired_token';
type Refusal = { status: number; code: string };

const reply = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) });
const ok = (data: unknown) => reply(200, { data });
const refuse = ({ status, code }: Refusal) => reply(status, { code, error: `Refused: ${code}` });
const offline = () => {
  throw new TypeError('Network request failed');
};

const POLLS: Record<Poll, () => ReturnType<typeof reply>> = {
  pending: () => refuse({ status: 400, code: 'authorization_pending' }),
  slow_down: () => refuse({ status: 400, code: 'slow_down' }),
  unavailable: () => refuse({ status: 503, code: 'provider_unavailable' }),
  offline,
  access_denied: () => refuse({ status: 400, code: 'access_denied' }),
  expired_token: () => refuse({ status: 400, code: 'expired_token' }),
};

export function authState() {
  return {
    /** Answers the next polls give before the person finishes signing in. */
    polls: [] as Poll[],
    profile: { id: 'james', name: 'James' },
    devices: 0,
    issued: 0,
    access: '',
    refresh: '',
    refreshes: 0,
    replay: null as { token: string; until: number; reply: ReturnType<typeof ok> } | null,
    down: false,
    invitation: null as Refusal | null,
    declined: false,
  };
}
export type AuthState = ReturnType<typeof authState>;

function grant(auth: AuthState) {
  auth.issued += 1;
  auth.access = `access-${auth.issued}`;
  auth.refresh = `refresh-${auth.issued}`;
  return ok({
    accessToken: auth.access,
    refreshToken: auth.refresh,
    expiresIn: 900,
    refreshExpiresIn: 7_776_000,
  });
}

function end(auth: AuthState) {
  auth.replay = null;
  auth.access = '';
  auth.refresh = '';
}

function refresh(auth: AuthState, token: unknown) {
  auth.refreshes += 1;
  if (token && token === auth.refresh) {
    const reply = grant(auth);
    auth.replay = { token, until: Date.now() + 60_000, reply };
    return reply;
  }
  if (auth.replay && token === auth.replay.token && Date.now() < auth.replay.until) return auth.replay.reply;
  end(auth);
  return refuse({ status: 401, code: 'unauthorized' });
}

function device(auth: AuthState) {
  auth.devices += 1;
  return ok({
    userCode: 'WXYZ-1234',
    verificationUri: `${CLOUD}/device`,
    deviceCode: `device-${auth.devices}`,
    interval: 1,
    expiresIn: 600,
  });
}

function invitation(auth: AuthState, action: string, body?: Body) {
  if (auth.invitation) return refuse(auth.invitation);
  if (body?.link !== CLOUD_LINK) return refuse({ status: 404, code: 'invitation_not_found' });
  if (action === 'preview')
    return ok({
      id: 'i1',
      projectId: 'garden',
      projectName: 'Garden',
      inviterName: 'Olivia',
      expiresAt: '2026-12-30T12:00:00Z',
    });
  auth.declined = action === 'decline';
  return ok(null);
}

/** The account part of Cloud. Undefined means the caller is signed in and asked for something else. */
export function answerAuth(auth: AuthState, path: string, bearer: string | undefined, body?: Body) {
  if (auth.down) return offline();
  if (path === '/v1/auth/device') return device(auth);
  if (path === '/v1/auth/token') {
    const next = auth.polls.shift();
    return next ? POLLS[next]() : grant(auth);
  }
  if (path === '/v1/auth/refresh') return refresh(auth, body?.refreshToken);
  if (!auth.access || bearer !== `Bearer ${auth.access}`) return refuse({ status: 401, code: 'unauthorized' });
  if (path.startsWith('/v1/auth/sign-out')) {
    end(auth);
    return ok(null);
  }
  if (path === '/v1/me') return ok(auth.profile);
  if (path.startsWith('/v1/invitations/')) return invitation(auth, path.split('/').pop()!, body);
  return undefined;
}

export function fakeAuth() {
  const auth = authState();
  const calls: { path: string; body?: Body }[] = [];
  const fetch = async (href: string, init: RequestInit) => {
    const { pathname: path } = new URL(href);
    const body = init.body ? (JSON.parse(String(init.body)) as Body) : undefined;
    calls.push({ path, body });
    const bearer = (init.headers as Record<string, string>).Authorization;
    return answerAuth(auth, path, bearer, body) ?? ok([]);
  };
  const sent = (path: string) => calls.filter((call) => call.path === path);
  return { auth, calls, sent, fetch };
}
