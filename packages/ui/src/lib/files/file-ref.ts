/**
 * lib/files/file-ref.ts — canonical path-flavor normalizer.
 *
 * Why: chat tool-cards emit absolute worktree paths, the file tree emits
 * base-relative paths, and LSP go-to-def emits file:// URIs — all into the
 * same `open-file` surface intent. Without normalization the tabs store keys
 * on the raw mixed-flavor string, causing the same file to become two tabs and
 * two editor buffers (dirty-buffer desync — review finding F1).
 */

import { fileUriToPath } from './file-uri';

// ── Types ────────────────────────────────────────────────────────────────────

/**
 * Canonical, normalized file reference.
 *
 * `relative` is the canonical key used for tabs + editor buffers:
 *   - base-relative when the path is inside a known base.
 *   - the absolute path itself when `isExternal` is true (round-trips cleanly
 *     through the Tauri/external-file fallback).
 */
export interface FileRef {
  /**
   * The canonical path string — base-relative for known paths, the absolute
   * path for external ones. Always uses forward-slash separators.
   */
  relative: string;
  /**
   * Absolute POSIX path. Present whenever the input was absolute, a
   * file:// URI, or an already-relative path joined against a known base
   * (worktree first, then project). Undefined only when the input is
   * already-relative and neither base is defined.
   */
  absolute?: string;
  /** True when the path lives outside every known base. */
  isExternal: boolean;
}

/**
 * The active workspace bases. Both are optional; the subscriber populates
 * whatever it has from the active thread's SessionCustom + project list.
 */
export interface FileBases {
  /** Absolute path to the active chat's worktree (from SessionCustom.worktreePath). */
  worktreePath?: string;
  /** Absolute path to the active project (from Project.path). */
  projectPath?: string;
}

// ── Implementation ────────────────────────────────────────────────────────────

/**
 * Normalize a raw path of any flavor into a canonical FileRef.
 *
 * Accepted inputs:
 *   - absolute POSIX path (`/Users/…/src/a.ts`) — strips the matching base
 *   - `file://` URI (`file:///Users/…/src/a.ts`) — decoded then relativized
 *   - already-relative (`src/a.ts`) — kept as-is (`./ ` prefix stripped)
 *   - external (absolute but outside all bases) — `isExternal: true`
 *
 * Worktree base takes precedence over project base: a worktree path is
 * resolved against the worktree first, even if the project root is a parent
 * of the worktree.
 */
export function toFileRef(rawPath: string, bases: FileBases): FileRef {
  const normalized = isPosixHtmlPath(rawPath) ? rawPath : normalizeSeparators(rawPath);

  // file:// URI → decode to absolute then recurse.
  if (normalized.startsWith('file://')) {
    const decoded = fileUriToPath(normalized);
    return toFileRef(decoded, bases);
  }

  // Already-relative: strip leading ./ if present, join against the first
  // defined base (worktree first, then project) for `absolute`.
  if (!normalized.startsWith('/')) {
    const stripped = normalized.startsWith('./') ? normalized.slice(2) : normalized;
    const base = bases.worktreePath ?? bases.projectPath;
    const absolute = base ? `${base.endsWith('/') ? base.slice(0, -1) : base}/${stripped}` : undefined;
    return { relative: stripped, absolute, isExternal: false };
  }

  // Absolute path: try bases in precedence order (worktree first).
  const orderedBases: (string | undefined)[] = [bases.worktreePath, bases.projectPath];
  for (const base of orderedBases) {
    if (!base) continue;
    const rel = relativeUnder(base, normalized);
    if (rel !== null) {
      return { relative: rel, absolute: normalized, isExternal: false };
    }
  }

  // External: no base matched.
  return { relative: normalized, absolute: normalized, isExternal: true };
}

export function isHtmlFile(path: string): boolean {
  return /\.html?$/i.test(path);
}

// On POSIX a backslash belongs to the HTML name the daemon must authorize.
function isPosixHtmlPath(path: string) {
  return isHtmlFile(path) && !/^[a-z]:[\\/]/i.test(path);
}

function cleanOpenPath(path: string, literal: boolean): string {
  const normalized = literal ? path : normalizeSeparators(path);
  const segments = normalized.split('/').filter((segment) => segment && segment !== '.');
  return (normalized.startsWith('/') ? '/' : '') + segments.join('/');
}

export function fileOpenPaths(rawPath: string, bases: FileBases) {
  const decoded = fileUriToPath(rawPath);
  const literal = isPosixHtmlPath(decoded);
  const path = cleanOpenPath(decoded, literal);
  const base = bases.worktreePath ?? bases.projectPath;
  const { relative, absolute } = toFileRef(path, { worktreePath: base && cleanOpenPath(base, literal) });
  // A symlink before .. can leave the worktree, so the daemon needs the original path.
  if (path.split('/').includes('..') && absolute && relative !== absolute) {
    return { key: relative, absolute, path, alternatePath: path === absolute ? relative : absolute };
  }
  return { key: relative, absolute, path: relative };
}

/** Starts at a root, a home folder, a drive or a step up: read as a whole path wherever it stands. */
const STANDS_ALONE = /^(?:[/\\~]|\.{1,2}(?:[/\\]|$)|[a-z][\w+.-]*:)/i;

/**
 * A file under `folder` without it, and any other path whole, so two files never read alike. A path that says no
 * folder gets a `./`: where the agent stands is not known, and may not be `folder`.
 */
export function pathWithin(folder: string | undefined, path: string): string {
  if (!folder) return path;
  const inside = relativeUnder(folder, path);
  if (inside === null) return STANDS_ALONE.test(path) ? path : `./${path}`;
  return inside && !STANDS_ALONE.test(inside) ? inside : path;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Replace backslashes with forward slashes (Windows paths or mixed paths). */
function normalizeSeparators(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * Return `path` relative to `base` if it is contained, else null.
 * Handles trailing slashes on the base.
 */
function relativeUnder(base: string, path: string): string | null {
  const normBase = base.endsWith('/') ? base.slice(0, -1) : base;
  if (path === normBase) return '';
  const prefix = normBase + '/';
  if (path.startsWith(prefix)) return path.slice(prefix.length);
  return null;
}
