type Env = Record<string, string | boolean | undefined>;

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function hostLabel(botId: string) {
  const hex = Array.from(new TextEncoder().encode(botId), (b) => b.toString(16).padStart(2, '0')).join('');
  const label = 'bot-' + hex;
  if (!botId || label.length > 63) throw new Error('This shared bot has an invalid ID.');
  return label;
}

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
  const label = hostLabel(botId);
  const fixture = env.DEV === true || (env.MODE === 'development' && globalThis.location?.hostname === 'localhost');
  const port = fixture ? testPort(botId, env.VITE_MAINFRAME_TEST_BOTS) : undefined;
  if (port) return `http://127.0.0.1:${port}`;
  const domain = typeof env.VITE_MAINFRAME_WORKER_DOMAIN === 'string' ? env.VITE_MAINFRAME_WORKER_DOMAIN : '';
  if (!DOMAIN.test(domain)) throw new Error('Shared bots are unavailable in this build.');
  return `https://${label}.${domain}`;
}
