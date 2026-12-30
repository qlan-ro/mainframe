/** One record per draft, person and worker, kept in this browser so that it outlives a restart. */
export type RecordScope = {
  accountId: string;
  worker: string;
  membershipId: string;
  projectId: string;
  draftId: string;
};

const keyOf = (prefix: string, scope: RecordScope) =>
  prefix + JSON.stringify([scope.accountId, scope.worker, scope.membershipId, scope.projectId, scope.draftId]);

function storage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function scopedRecord<T>(prefix: string, isValid: (value: Partial<T>) => boolean) {
  const memory = new Map<string, T>();
  function parse(raw: string | null | undefined): T | undefined {
    if (!raw) return undefined;
    try {
      const value = JSON.parse(raw) as Partial<T>;
      return isValid(value) ? (value as T) : undefined;
    } catch {
      return undefined;
    }
  }
  return {
    save(scope: RecordScope, record: T) {
      const key = keyOf(prefix, scope);
      memory.set(key, record);
      try {
        storage()?.setItem(key, JSON.stringify(record));
      } catch {
        // Storage is full or blocked: the in-memory copy still covers this session.
      }
    },
    read(scope: RecordScope) {
      const key = keyOf(prefix, scope);
      try {
        return parse(storage()?.getItem(key)) ?? memory.get(key);
      } catch {
        return memory.get(key);
      }
    },
    clear(scope: RecordScope) {
      const key = keyOf(prefix, scope);
      memory.delete(key);
      try {
        storage()?.removeItem(key);
      } catch {
        // Nothing to clear when storage is unavailable.
      }
    },
  };
}
