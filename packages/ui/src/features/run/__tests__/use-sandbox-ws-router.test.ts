import { expect, it } from 'vitest';
import { routeLaunchEvent, type SandboxRouterStore } from '../use-sandbox-ws-router';

const scope = { projectId: 'p', effectivePath: '/r' };
const dev = { ...scope, name: 'dev' };
const url = 'https://xyz.trycloudflare.com';

it.each<[{ type: string; [field: string]: unknown }, [keyof SandboxRouterStore, ...unknown[]][]]>([
  [{ type: 'launch.output', ...dev, data: 'hi', stream: 'stderr' }, [['appendLog', 'p:/r', 'dev', 'hi', 'stderr']]],
  [
    { type: 'launch.status', ...dev, status: 'starting' },
    [
      ['clearLogsForProcess', 'p:/r', 'dev'],
      ['closePage', 'p:/r', 'dev'],
      ['setProcessStatus', 'p:/r', 'dev', 'starting'],
    ],
  ],
  [{ type: 'launch.status', ...dev, status: 'running' }, [['setProcessStatus', 'p:/r', 'dev', 'running']]],
  [
    { type: 'launch.status', ...dev, status: 'stopped' },
    [
      ['setProcessStatus', 'p:/r', 'dev', 'stopped'],
      ['clearTunnel', 'p:/r', 'dev'],
    ],
  ],
  [
    { type: 'launch.tunnel', ...dev, url },
    [
      ['appendLog', 'p:/r', 'dev', `[tunnel] ${url}\n`, 'stdout'],
      ['setTunnelUrl', 'p:/r', 'dev', url],
    ],
  ],
  [
    { type: 'launch.tunnel.failed', ...dev, error: 'timeout' },
    [
      ['appendLog', 'p:/r', 'dev', '[tunnel.failed] timeout\n', 'stderr'],
      ['setTunnelError', 'p:/r', 'dev', 'timeout'],
    ],
  ],
  [
    { type: 'launch.port.timeout', ...dev, port: 3000 },
    [['appendLog', 'p:/r', 'dev', '[port.timeout] port 3000\n', 'stderr']],
  ],
  [{ type: 'launch.page', ...dev, port: 5173 }, [['openPage', 'p:/r', 'dev', 5173]]],
  [{ type: 'launch.scopeReleased', ...scope }, [['releaseRunScope', 'p:/r']]],
  [{ type: 'message.added' }, []],
])('routes %j to the store under its scope', (event, expected) => {
  const calls: unknown[][] = [];
  const store = new Proxy(
    {},
    {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          calls.push([method, ...args]),
    },
  );
  routeLaunchEvent(event as never, store as SandboxRouterStore);
  expect(calls).toEqual(expected);
});
