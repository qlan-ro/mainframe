/**
 * lib/files/file-href.ts — the single predicate for "is this href a file
 * reference".
 *
 * Both the markdown `urlTransform` (so the sanitiser stops stripping a file
 * link) and `SmartLink` (so the anchor renders as a file reference instead of
 * a web link) call this same function — if the two disagreed, one would treat
 * an href as a live link that the other treats as plain text.
 */

export interface FileHrefTarget {
  /**
   * The href with any trailing position removed. Percent-decoded,
   * except for a `file://` target — `toFileRef` decodes those itself, so
   * decoding here too would double-decode.
   */
  path: string;
  /** 0-based line number, present only when the href carried a numeric suffix. */
  line?: number;
  /** 0-based character offset. Always present when `line` is. */
  character?: number;
}

const SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.-]*):/;
// `package.json:12` also has the shape of a scheme; the dot tells it from `tel:12` and `localhost:12`.
const ROOT_FILE_LINE_RE = /^[^:/?#]*\.[^:/?#]*:\d+(?::\d+)?$/;
const SUFFIX_RE = /:(\d+)(?::(\d+))?$/;
const CODEX_SUFFIX_RE = /#L(\d+)(?:C(\d+))?$/;
type FileHrefSource = 'explicit' | 'bare';

function schemeOf(href: string): string | undefined {
  return ROOT_FILE_LINE_RE.test(href) ? undefined : SCHEME_RE.exec(href)?.[1]?.toLowerCase();
}

function splitSuffix(href: string): FileHrefTarget {
  const match = SUFFIX_RE.exec(href) ?? CODEX_SUFFIX_RE.exec(href);
  if (!match) return { path: href };
  const line = Math.max(0, Number(match[1]) - 1);
  const character = match[2] === undefined ? 0 : Math.max(0, Number(match[2]) - 1);
  return { path: href.slice(0, match.index), line, character };
}

export function startsWithRouteSegment(href: string): boolean {
  return /^(?:\([\w-]+\)|\[(?:\.\.\.)?[\w-]+\]|\[\[\.\.\.[\w-]+\]\])\//.test(href);
}

/** A single-segment relative target with a dot and no leading `.` is a hostname (`example.com/page`), not a path. */
function looksLikeHostname(href: string, source: FileHrefSource): boolean {
  if (source === 'bare' && startsWithRouteSegment(href)) return false;
  const firstSlash = href.indexOf('/');
  if (firstSlash === -1) return false;
  const firstSegment = href.slice(0, firstSlash);
  return firstSegment.includes('.') && !firstSegment.startsWith('.');
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Classifies `href` as a file reference, or returns `null` for anything else (web links, anchors, queries). */
export function parseFileHref(href: string, source: FileHrefSource = 'explicit'): FileHrefTarget | null {
  if (!href || href.startsWith('#') || href.startsWith('?')) return null;

  const scheme = schemeOf(href);
  const isFileUri = scheme === 'file';
  if (scheme !== undefined && !isFileUri) return null;

  if (!isFileUri && !href.startsWith('/') && looksLikeHostname(href, source)) return null;

  const { path, line, character } = splitSuffix(href);
  return { path: isFileUri ? path : safeDecode(path), line, character };
}

/** Joins `relative` to the folder of `file`, resolving `.` and `..` as a URL does. */
function joinToFolderOf(file: string, relative: string): string {
  const segments = file.split('/').slice(0, -1);
  for (const segment of relative.split('/')) {
    const parent = segments[segments.length - 1];
    if (segment === '..' && parent && parent !== '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }
  return segments.join('/');
}

/** `parseFileHref` for a target written inside `file`, which a relative one starts from. Drops a heading anchor. */
export function resolveFileHref(href: string, file: string): FileHrefTarget | null {
  const isRelative = /^[^/#?]/.test(href) && schemeOf(href) === undefined;
  const address = href.replace(/[?#](?!L\d+(?:C\d+)?$).*$/, '');
  // The `./` marks `example.com/page` as a path: a document's link to a site has a scheme.
  const target = parseFileHref(isRelative ? `./${address}` : address, 'bare');
  return target && isRelative ? { ...target, path: joinToFolderOf(file, target.path) } : target;
}
