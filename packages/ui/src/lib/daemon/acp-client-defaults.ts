import { getActiveDaemon } from './active-daemon';
import { consumeBootSocket } from './boot-preflight';
import type { ClientSocket } from '@qlan-ro/mainframe-client-core';

export function defaultUrl(profile: string): string {
  const target = getActiveDaemon();
  const base = `${target.baseUrl.replace(/^http/, 'ws')}/acp/${encodeURIComponent(profile)}`;
  return target.token ? `${base}?token=${encodeURIComponent(target.token)}` : base;
}

export function defaultSocketFactory(url: string): ClientSocket {
  return consumeBootSocket(url) ?? (new WebSocket(url) as unknown as ClientSocket);
}
