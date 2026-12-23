import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';

/** The project filter that earlier versions stored for the active worker. The sidebar turns it into hidden projects. */
export function readOldProjectFilter(): ReadonlySet<string> {
  const stored = localStorage.getItem(daemonScopedKey('mf:filterProjectIds'));
  if (stored === null) {
    const single = localStorage.getItem(daemonScopedKey('mf:filterProjectId'));
    return new Set(single === null ? [] : [single]);
  }
  try {
    const parsed: unknown = JSON.parse(stored);
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    /* expected: a corrupt entry reads as no filter */
    return new Set();
  }
}
