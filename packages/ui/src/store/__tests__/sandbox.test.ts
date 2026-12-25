import { it, expect, beforeEach } from 'vitest';
import { useSandboxStore } from '../sandbox';

const sandbox = () => useSandboxStore.getState();

beforeEach(() => {
  useSandboxStore.setState({
    captures: [],
    processStatuses: {},
    logsOutput: [],
    selectedConfigByScope: {},
    lastStartedProcess: null,
    tunnelUrls: {},
    tunnelErrors: {},
  });
});

it('keeps the newest 500 captures and removes one by id', () => {
  for (let i = 0; i < 510; i++) sandbox().addCapture({ type: 'screenshot', imageDataUrl: `d${i}` });
  expect(sandbox().captures).toHaveLength(500);
  expect(sandbox().captures[0]!.imageDataUrl).toBe('d10');
  expect(sandbox().captures[499]!.imageDataUrl).toBe('d509');
  sandbox().removeCapture(sandbox().captures[0]!.id);
  expect(sandbox().captures).toHaveLength(499);
  expect(sandbox().captures[0]!.imageDataUrl).toBe('d11');
});

it('keeps the newest 500 log lines and clears only one process’s lines in one scope', () => {
  for (let i = 0; i < 510; i++) sandbox().appendLog('proj:/p', 'dev', `line${i}`, 'stdout');
  expect(sandbox().logsOutput).toHaveLength(500);
  expect(sandbox().logsOutput[0]!.data).toBe('line10');
  expect(sandbox().logsOutput[499]!.data).toBe('line509');
  expect(sandbox().logsOutput[1]!.seq).toBeGreaterThan(sandbox().logsOutput[0]!.seq);

  sandbox().clearLogsForProcess('proj:/p', 'dev');
  sandbox().appendLog('proj:/a', 'dev', 'a-dev', 'stdout');
  sandbox().appendLog('proj:/a', 'api', 'a-api', 'stdout');
  sandbox().appendLog('proj:/b', 'dev', 'b-dev', 'stdout');
  sandbox().clearLogsForProcess('proj:/a', 'dev');
  expect(sandbox().logsOutput.map((l) => l.data)).toEqual(['a-api', 'b-dev']);
});

it('retains a quiet launch while a different one fills its buffer', () => {
  sandbox().appendLog('proj:/p', 'api', 'quiet', 'stdout');
  for (let i = 0; i < 510; i++) sandbox().appendLog('proj:/p', 'dev', String(i), 'stdout');
  expect(sandbox().logsOutput.map((entry) => entry.data)).toContain('quiet');
});

it('keys process status and the selected config by scope', () => {
  sandbox().setProcessStatus('proj:/a', 'dev', 'running');
  sandbox().setProcessStatus('proj:/b', 'dev', 'stopped');
  sandbox().setProcessStatus('proj:/a', 'api', 'starting');
  sandbox().setSelectedConfig('proj:/a', 'dev');
  sandbox().setSelectedConfig('proj:/b', 'api');
  expect(sandbox().processStatuses).toEqual({
    'proj:/a': { dev: 'running', api: 'starting' },
    'proj:/b': { dev: 'stopped' },
  });
  expect(sandbox().selectedConfigByScope).toEqual({ 'proj:/a': 'dev', 'proj:/b': 'api' });
});

it('seedTunnelUrls merges urls into the scope and clears stale errors for seeded names', () => {
  sandbox().setTunnelUrl('proj:/b', 'web', 'https://b.trycloudflare.com');
  sandbox().setTunnelError('proj:/a', 'web', 'was failing');
  sandbox().seedTunnelUrls('proj:/a', { web: 'https://web.trycloudflare.com' });
  expect(sandbox().tunnelUrls).toEqual({
    'proj:/a': { web: 'https://web.trycloudflare.com' },
    'proj:/b': { web: 'https://b.trycloudflare.com' },
  });
  expect(sandbox().tunnelErrors['proj:/a']?.['web']).toBeUndefined();
});

it('clearTunnel removes one tunnel’s url and error, keeping its siblings and other scopes', () => {
  sandbox().setTunnelError('proj:/a', 'web', 'stale');
  sandbox().setTunnelUrl('proj:/a', 'web', 'https://a.trycloudflare.com');
  sandbox().setTunnelUrl('proj:/a', 'api', 'https://api.trycloudflare.com');
  sandbox().setTunnelUrl('proj:/b', 'web', 'https://b.trycloudflare.com');
  sandbox().clearTunnel('proj:/a', 'web');
  expect(sandbox().tunnelUrls).toEqual({
    'proj:/a': { api: 'https://api.trycloudflare.com' },
    'proj:/b': { web: 'https://b.trycloudflare.com' },
  });
  expect(sandbox().tunnelErrors).toEqual({ 'proj:/a': {} });
});
