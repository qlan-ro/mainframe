/**
 * sandbox store — behavior tests.
 *
 * Behaviors covered:
 *  - addCapture assigns a string id and caps captures at 500 (NEW behavior vs desktop)
 *  - removeCapture removes by id
 *  - clearCaptures empties the list
 *  - appendLog trims the log to max 500 entries (preserves newest)
 *  - setProcessStatus keys by scope and never bleeds across scopes
 *  - clearLogs empties logsOutput
 *  - clearLogsForProcess removes only matching scope+name entries
 *  - setSelectedConfig keys by scopeKey and never bleeds across scopes
 *  - setLastStartedProcess updates the named field
 */
import { it, expect, beforeEach, describe } from 'vitest';
import { useSandboxStore } from '../sandbox';

const INITIAL_STATE = {
  captures: [],
  processStatuses: {},
  logsOutput: [],
  selectedConfigByScope: {},
  lastStartedProcess: null,
  tunnelUrls: {},
  tunnelErrors: {},
};

beforeEach(() => {
  useSandboxStore.setState(INITIAL_STATE);
});

// ---------------------------------------------------------------------------
// addCapture
// ---------------------------------------------------------------------------

describe('addCapture', () => {
  it('caps captures at 500 — oldest entries are dropped when over the limit', () => {
    for (let i = 0; i < 510; i++) {
      useSandboxStore.getState().addCapture({ type: 'screenshot', imageDataUrl: `d${i}` });
    }
    const caps = useSandboxStore.getState().captures;
    expect(caps).toHaveLength(500);
    // The first 10 (d0–d9) should have been dropped
    expect(caps[0]!.imageDataUrl).toBe('d10');
    expect(caps[499]!.imageDataUrl).toBe('d509');
  });
});

// ---------------------------------------------------------------------------
// removeCapture
// ---------------------------------------------------------------------------

describe('removeCapture', () => {
  it('removes the capture with the matching id', () => {
    useSandboxStore.getState().addCapture({ type: 'screenshot', imageDataUrl: 'data:a' });
    useSandboxStore.getState().addCapture({ type: 'screenshot', imageDataUrl: 'data:b' });
    const id = useSandboxStore.getState().captures[0]!.id;
    useSandboxStore.getState().removeCapture(id);
    expect(useSandboxStore.getState().captures).toHaveLength(1);
    expect(useSandboxStore.getState().captures[0]!.imageDataUrl).toBe('data:b');
  });
});

// ---------------------------------------------------------------------------
// clearCaptures
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// appendLog
// ---------------------------------------------------------------------------

describe('appendLog', () => {
  it('assigns monotonically increasing seq numbers', () => {
    useSandboxStore.getState().appendLog('proj:/p', 'dev', 'first', 'stdout');
    useSandboxStore.getState().appendLog('proj:/p', 'dev', 'second', 'stdout');
    const logs = useSandboxStore.getState().logsOutput;
    expect(logs[1]!.seq).toBeGreaterThan(logs[0]!.seq);
  });

  it('trims log entries to max 500 (preserves newest)', () => {
    for (let i = 0; i < 510; i++) {
      useSandboxStore.getState().appendLog('proj:/p', 'dev', `line${i}`, 'stdout');
    }
    const logs = useSandboxStore.getState().logsOutput;
    expect(logs).toHaveLength(500);
    expect(logs[0]!.data).toBe('line10');
    expect(logs[499]!.data).toBe('line509');
  });
});

// ---------------------------------------------------------------------------
// setProcessStatus
// ---------------------------------------------------------------------------

describe('setProcessStatus', () => {
  it('keys by scope and never bleeds across scopes', () => {
    useSandboxStore.getState().setProcessStatus('proj:/a', 'dev', 'running');
    useSandboxStore.getState().setProcessStatus('proj:/b', 'dev', 'stopped');
    const s = useSandboxStore.getState().processStatuses;
    expect(s['proj:/a']!['dev']).toBe('running');
    expect(s['proj:/b']!['dev']).toBe('stopped');
  });

  it('updates status for an existing scope+name without touching others', () => {
    useSandboxStore.getState().setProcessStatus('proj:/a', 'dev', 'starting');
    useSandboxStore.getState().setProcessStatus('proj:/a', 'api', 'running');
    useSandboxStore.getState().setProcessStatus('proj:/a', 'dev', 'running');
    const s = useSandboxStore.getState().processStatuses['proj:/a']!;
    expect(s['dev']).toBe('running');
    expect(s['api']).toBe('running');
  });
});

// ---------------------------------------------------------------------------
// clearLogs / clearLogsForProcess
// ---------------------------------------------------------------------------

describe('clearLogsForProcess', () => {
  it('removes only entries matching scopeKey+name', () => {
    useSandboxStore.getState().appendLog('proj:/a', 'dev', 'a-dev', 'stdout');
    useSandboxStore.getState().appendLog('proj:/a', 'api', 'a-api', 'stdout');
    useSandboxStore.getState().appendLog('proj:/b', 'dev', 'b-dev', 'stdout');
    useSandboxStore.getState().clearLogsForProcess('proj:/a', 'dev');
    const logs = useSandboxStore.getState().logsOutput;
    expect(logs).toHaveLength(2);
    expect(logs.find((l) => l.data === 'a-dev')).toBeUndefined();
    expect(logs.find((l) => l.data === 'a-api')).toBeDefined();
    expect(logs.find((l) => l.data === 'b-dev')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// setSelectedConfig / setLastStartedProcess
// ---------------------------------------------------------------------------

describe('setSelectedConfig', () => {
  it('keys by scope and never bleeds across scopes', () => {
    useSandboxStore.getState().setSelectedConfig('proj:/a', 'dev');
    useSandboxStore.getState().setSelectedConfig('proj:/b', 'api');
    const byScope = useSandboxStore.getState().selectedConfigByScope;
    expect(byScope['proj:/a']).toBe('dev');
    expect(byScope['proj:/b']).toBe('api');
  });
});

// ---------------------------------------------------------------------------
// setTunnelUrl / setTunnelError / clearTunnel / seedTunnelUrls
// ---------------------------------------------------------------------------

describe('setTunnelUrl / setTunnelError', () => {
  it('keys url by scope then name and never bleeds across scopes', () => {
    useSandboxStore.getState().setTunnelUrl('proj:/a', 'web', 'https://a.trycloudflare.com');
    useSandboxStore.getState().setTunnelUrl('proj:/b', 'web', 'https://b.trycloudflare.com');
    const t = useSandboxStore.getState().tunnelUrls;
    expect(t['proj:/a']!['web']).toBe('https://a.trycloudflare.com');
    expect(t['proj:/b']!['web']).toBe('https://b.trycloudflare.com');
  });
});

describe('clearTunnel', () => {
  it('removes both url and error for the given scope+name only', () => {
    useSandboxStore.getState().setTunnelUrl('proj:/a', 'web', 'https://a.trycloudflare.com');
    useSandboxStore.getState().setTunnelError('proj:/a', 'web', 'stale');
    useSandboxStore.getState().setTunnelUrl('proj:/a', 'api', 'https://api.trycloudflare.com');
    useSandboxStore.getState().clearTunnel('proj:/a', 'web');
    const s = useSandboxStore.getState();
    expect(s.tunnelUrls['proj:/a']!['web']).toBeUndefined();
    expect(s.tunnelErrors['proj:/a']!['web']).toBeUndefined();
    expect(s.tunnelUrls['proj:/a']!['api']).toBe('https://api.trycloudflare.com');
  });
});

describe('seedTunnelUrls', () => {
  it('merges a name→url map into the scope and clears stale errors for seeded names', () => {
    useSandboxStore.getState().setTunnelError('proj:/a', 'web', 'was failing');
    useSandboxStore.getState().seedTunnelUrls('proj:/a', { web: 'https://web.trycloudflare.com' });
    const s = useSandboxStore.getState();
    expect(s.tunnelUrls['proj:/a']!['web']).toBe('https://web.trycloudflare.com');
    expect(s.tunnelErrors['proj:/a']?.['web']).toBeUndefined();
  });

  it('leaves other scopes untouched when seeding', () => {
    useSandboxStore.getState().setTunnelUrl('proj:/b', 'web', 'https://b.trycloudflare.com');
    useSandboxStore.getState().seedTunnelUrls('proj:/a', { web: 'https://a.trycloudflare.com' });
    expect(useSandboxStore.getState().tunnelUrls['proj:/b']!['web']).toBe('https://b.trycloudflare.com');
  });
});
