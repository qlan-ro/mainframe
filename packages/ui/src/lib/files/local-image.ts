/**
 * Local image sources in assistant Markdown: classify a `src` as a host
 * filesystem path, and load its bytes from the daemon as a data URI.
 */
import { getExternalFile } from '@/lib/api/files';
import { apiBase } from '@/lib/api/http';
import { parseFileHref } from './file-href';
import { fileUriToPath } from './file-uri';

const ABSOLUTE_RE = /^(\/|[A-Za-z]:[\\/]|\\\\)/;

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

/** Absolute host path of a local image source (`file://` or absolute path), else `null`. */
export function localImagePath(src: string): string | null {
  // A drive letter parses as a URL scheme, so Windows paths bypass parseFileHref.
  if (/^([A-Za-z]:[\\/]|\\\\)/.test(src)) return src;
  const target = parseFileHref(src);
  if (!target) return null;
  const path = src.toLowerCase().startsWith('file:') ? fileUriToPath(target.path) : target.path;
  return ABSOLUTE_RE.test(path) ? path : null;
}

export function imageMimeForPath(path: string): string | null {
  const dot = path.lastIndexOf('.');
  if (dot === -1) return null;
  return IMAGE_MIME[path.slice(dot + 1).toLowerCase()] ?? null;
}

const loading = new Map<string, Promise<string>>();

/** Reads the image as a data URI. Only simultaneous loads share a read: the file at a path can change. */
export function loadLocalImage(path: string): Promise<string> {
  const mime = imageMimeForPath(path);
  if (!mime) return Promise.reject(new Error('not an image'));
  const key = apiBase() + path;
  const shared = loading.get(key);
  if (shared) return shared;
  const promise = getExternalFile(0, path, 'base64')
    .then((b64) => `data:${mime};base64,${b64}`)
    .finally(() => loading.delete(key));
  loading.set(key, promise);
  return promise;
}
