/**
 * resolveUrlTabTarget — the rules of the priority-ordered contract (#281, #438) that the mounted
 * `UrlTabInstance` tests do not reach.
 */
import { expect, it } from 'vitest';
import { resolveUrlTabTarget, type UrlTabTarget, type UrlTabTunnelInput } from '../resolve-url-target';

const ORIGIN = 'https://abc.trycloudflare.com';
const ready = { state: 'ready', url: ORIGIN, dnsVerified: true } as const;
const direct = (url: string): UrlTabTarget => ({ kind: 'direct', url });
const failed = (error: string): UrlTabTarget => ({ kind: 'failed', error });

it.each<[rule: string, input: Partial<UrlTabTunnelInput>, target: UrlTabTarget]>([
  ['a public address is direct', { url: 'https://example.com/x' }, direct('https://example.com/x')],
  ['a LAN address is direct', { url: 'http://192.168.1.5:3000/' }, direct('http://192.168.1.5:3000/')],
  [
    'an unknown daemon port fails once the watchdog fires',
    { daemonPort: null, timedOut: true },
    failed('The worker did not report its tunnel settings within 120 seconds'),
  ],
  [
    'no chat to start a tunnel for fails at once, even with one running',
    { entry: ready, hasChat: false },
    failed('Open a session to tunnel port 5173: a tunnel is started for a session'),
  ],
  [
    'a tunnel that went before this tab’s start was answered is stopped',
    { everHadEntry: true },
    { kind: 'stopped', port: 5173 },
  ],
  ['an error without a message has a default', { entry: { state: 'error' } }, failed('Tunnel failed to start')],
  [
    'an HTTPS address never loads through a plain-HTTP tunnel',
    { url: 'https://localhost:8443/app', httpsOrigins: true, entry: { ...ready, scheme: 'http' }, startUrl: ORIGIN },
    failed('Port 8443 is already tunnelled over HTTP; stop that tunnel to open it over HTTPS'),
  ],
])('%s', (_rule, input, target) => {
  const base: UrlTabTunnelInput = {
    url: 'http://localhost:5173/',
    isLocal: false,
    daemonPort: 31415,
    entry: undefined,
    startUrl: null,
    startError: null,
    hasChat: true,
    timedOut: false,
    everHadEntry: false,
  };
  expect(resolveUrlTabTarget({ ...base, ...input })).toEqual(target);
});
