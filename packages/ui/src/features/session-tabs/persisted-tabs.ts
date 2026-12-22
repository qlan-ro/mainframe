import { SESSION_TABS_STORAGE_KEY } from './tabs-model';
interface PersistedTabs {
  ids: string[];
  preview: string | null;
  /** v3 only: the open split's pair, which v4 has no split to show (`migrateSplitPair`). */
  zones: string[];
}

const NOTHING_PERSISTED: PersistedTabs = { ids: [], preview: null, zones: [] };

export function readPersisted(): PersistedTabs {
  try {
    const raw = localStorage.getItem(SESSION_TABS_STORAGE_KEY);
    if (!raw) return NOTHING_PERSISTED;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return NOTHING_PERSISTED;
    const { ids, preview, zones } = parsed as { ids?: unknown; preview?: unknown; zones?: unknown };
    return {
      ids: Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [],
      // v1 payloads carry no preview — every restored tab was pinned.
      preview: typeof preview === 'string' ? preview : null,
      zones: Array.isArray(zones) ? zones.filter((id): id is string => typeof id === 'string') : [],
    };
  } catch {
    /* expected — corrupt storage reads as no persisted tabs */
    return NOTHING_PERSISTED;
  }
}
