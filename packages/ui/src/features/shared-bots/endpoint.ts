import { sharedBotHostLabel, sharedBotOrigin } from '@qlan-ro/mainframe-client-core/api/shared-bot-host';

type Env = Record<string, string | boolean | undefined>;

function testPort(botId: string, mapping: unknown) {
  if (typeof mapping !== 'string' || !mapping) return undefined;
  let ports: unknown;
  try {
    ports = JSON.parse(mapping);
  } catch {
    throw new Error('Invalid shared bot test mapping.');
  }
  const port = ports && typeof ports === 'object' ? (ports as Record<string, unknown>)[botId] : undefined;
  if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535)
    throw new Error('This shared bot has no test port.');
  return port as number;
}

export function botOrigin(botId: string, env: Env = import.meta.env as Env) {
  sharedBotHostLabel(botId);
  const fixture = env.DEV === true || (env.MODE === 'development' && globalThis.location?.hostname === 'localhost');
  const port = fixture ? testPort(botId, env.VITE_MAINFRAME_TEST_BOTS) : undefined;
  if (port) return `http://127.0.0.1:${port}`;
  return sharedBotOrigin(botId, env.VITE_MAINFRAME_WORKER_DOMAIN);
}
