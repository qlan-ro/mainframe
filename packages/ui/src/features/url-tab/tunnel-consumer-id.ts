/**
 * The id a URL tab gives the daemon when it shows a port tunnel (#438). The
 * daemon keeps a tunnel while any consumer holds it, so the id must be unique
 * across clients (the client part) and across this client's tabs (the tab id).
 *
 * The client part is kept in localStorage so a reload — whose rehydrated tabs
 * keep their ids — re-registers and later releases the same consumers instead
 * of leaving the pre-reload ones holding the tunnel forever. Storage can be
 * unavailable (a private window, blocked site data); a per-launch id is then
 * the best there is.
 */
const STORAGE_KEY = 'mf:tunnel-client-id';

let cached: string | null = null;

function newId(): string {
  return crypto.randomUUID();
}

function clientId(): string {
  if (cached !== null) return cached;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      cached = stored;
      return stored;
    }
    cached = newId();
    localStorage.setItem(STORAGE_KEY, cached);
  } catch {
    /* expected: storage unavailable — keep the in-memory id for this launch */
    cached ??= newId();
  }
  return cached;
}

export function tunnelConsumerId(tabId: string): string {
  return `${clientId()}:${tabId}`;
}
