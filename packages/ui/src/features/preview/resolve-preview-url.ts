/**
 * resolvePreviewUrl — pure locality resolution for the preview webview URL.
 *
 * Local daemon: always `http://localhost:${port}` (or null with no port) —
 * byte-for-byte unchanged from pre-tunnel behavior.
 *
 * Remote daemon: reads the tunnel URL/error keyed by `(scopeKey, config)`.
 * A config name is only unique within its scope — two projects or worktrees
 * can each run a `web` — so a tab with no scope reads nothing rather than the
 * first same-named config it finds in another scope.
 */
export interface ResolvedPreviewUrl {
  resolvedUrl: string | null;
  tunnelError: string | null;
}

/** The value for `config` in `scopeKey`'s table; `null` without a scope. */
export function readScoped<T>(
  table: Record<string, Record<string, T>>,
  scopeKey: string | undefined,
  config: string,
): T | null {
  if (!scopeKey) return null;
  return table[scopeKey]?.[config] ?? null;
}

export function resolvePreviewUrl(
  isLocal: boolean,
  port: number | null,
  config: string | undefined,
  scopeKey: string | undefined,
  tunnelUrls: Record<string, Record<string, string>>,
  tunnelErrors: Record<string, Record<string, string>>,
): ResolvedPreviewUrl {
  if (isLocal) {
    return { resolvedUrl: port != null ? `http://localhost:${port}` : null, tunnelError: null };
  }
  if (!config) {
    return { resolvedUrl: null, tunnelError: null };
  }
  return {
    resolvedUrl: readScoped(tunnelUrls, scopeKey, config),
    tunnelError: readScoped(tunnelErrors, scopeKey, config),
  };
}
