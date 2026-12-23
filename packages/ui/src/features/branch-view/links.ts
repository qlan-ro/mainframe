import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { ShareScope } from './scope';

/** `shares`: chat to the share it is published under. `forks`: share to the private chat forked from it. */
type Kind = 'shares' | 'forks';

function keyOf(kind: Kind, { account, project, member }: ShareScope) {
  return `mf:session-${kind}:` + JSON.stringify([getActiveDaemon().id, account.profile.id, project, member]);
}

function read(key: string): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Neither Cloud nor the worker reports which chat a share or a fork belongs to, so this device keeps it. */
export function links(kind: Kind, scope: ShareScope) {
  const key = keyOf(kind, scope);
  return {
    get: (from: string): string | undefined => read(key)[from],
    from: (to: string): string | undefined => Object.entries(read(key)).find(([, value]) => value === to)?.[0],
    set: (from: string, to: string) => localStorage.setItem(key, JSON.stringify({ ...read(key), [from]: to })),
    forget(to: string) {
      const kept = Object.entries(read(key)).filter(([, value]) => value !== to);
      localStorage.setItem(key, JSON.stringify(Object.fromEntries(kept)));
    },
  };
}
