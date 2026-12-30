import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import type { ShareScope } from './scope';

/** `shares`: chat to the share it is published under. `forks`: share to the private chat forked from it. */
type Kind = 'shares' | 'forks';

function keyOf(kind: Kind, { account, project, member }: ShareScope) {
  return `mf:session-${kind}:` + JSON.stringify([getActiveDaemon().id, account.profile.id, project, member]);
}

function read(key: string): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(guardedLocalStorage.getItem(key) ?? '{}');
    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Which chat a listed share or fork belongs to. Cloud never learns it, so this device keeps it. */
export function links(kind: Kind, scope: ShareScope) {
  const key = keyOf(kind, scope);
  return {
    get: (from: string): string | undefined => read(key)[from],
    from: (to: string): string | undefined => Object.entries(read(key)).find(([, value]) => value === to)?.[0],
    set: (from: string, to: string) => guardedLocalStorage.setItem(key, JSON.stringify({ ...read(key), [from]: to })),
    forget(to: string) {
      const kept = Object.entries(read(key)).filter(([, value]) => value !== to);
      guardedLocalStorage.setItem(key, JSON.stringify(Object.fromEntries(kept)));
    },
  };
}
