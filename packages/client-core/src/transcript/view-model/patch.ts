/** The ACP patch grammar: omitted keeps, `null` clears, a value replaces. */
export function patchField<T>(current: T | undefined, incoming: T | null | undefined): T | undefined {
  if (incoming === undefined) return current;
  return incoming === null ? undefined : incoming;
}

type Meta = Record<string, unknown>;

/**
 * `_meta` on an upsert patches by top-level key: an omitted key is kept, a `null` key is removed,
 * any other value replaces that key without merging nested objects. `null` itself clears it all.
 */
export function patchMeta(current: Meta | undefined, incoming: Meta | null | undefined): Meta | undefined {
  if (incoming === undefined) return current;
  if (incoming === null) return undefined;
  const next: Meta = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}
