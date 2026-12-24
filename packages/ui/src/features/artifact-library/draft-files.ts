import { diffLines } from 'diff';
import { ApiRequestError } from '@/lib/api/http';

const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'bmp',
  'pdf',
  'zip',
  'gz',
  'tar',
  'tgz',
  '7z',
  'rar',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'wav',
  'ogg',
  'mp4',
  'mov',
  'webm',
  'wasm',
  'exe',
  'dll',
  'so',
  'dylib',
  'bin',
  'sqlite',
  'db',
  'docx',
  'xlsx',
  'pptx',
]);

const RASTER_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const MARKDOWN_EXTENSIONS = new Set(['md', 'mdx', 'markdown']);
const HTML_EXTENSIONS = new Set(['html', 'htm']);

export type PreviewKind = 'markdown' | 'html' | 'text' | 'image' | 'binary';

export interface DecodedDraftFile {
  path: string;
  byteLength: number;
  isBinary: boolean;
  previewKind: PreviewKind;
  text: string | null;
  imageMime: string | null;
}

export interface DiffRow {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

export function fileExtension(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeTextToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function hasBinaryBytes(bytes: Uint8Array): boolean {
  const sampleLength = Math.min(bytes.length, 8192);
  let controlCount = 0;
  for (let i = 0; i < sampleLength; i += 1) {
    const b = bytes[i]!;
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) controlCount += 1;
  }
  return sampleLength > 0 && controlCount / sampleLength > 0.1;
}

function tryDecodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function decodeDraftFile(path: string, contentBase64: string): DecodedDraftFile {
  const ext = fileExtension(path);
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64ToBytes(contentBase64);
  } catch {
    return { path, byteLength: 0, isBinary: true, previewKind: 'binary', text: null, imageMime: null };
  }

  const imageMime = RASTER_IMAGE_MIME[ext] ?? null;
  if (imageMime) {
    return { path, byteLength: bytes.length, isBinary: true, previewKind: 'image', text: null, imageMime };
  }

  if (BINARY_EXTENSIONS.has(ext) || hasBinaryBytes(bytes)) {
    return { path, byteLength: bytes.length, isBinary: true, previewKind: 'binary', text: null, imageMime: null };
  }

  const text = tryDecodeUtf8(bytes);
  if (text === null) {
    return { path, byteLength: bytes.length, isBinary: true, previewKind: 'binary', text: null, imageMime: null };
  }

  const previewKind: PreviewKind = MARKDOWN_EXTENSIONS.has(ext)
    ? 'markdown'
    : HTML_EXTENSIONS.has(ext)
      ? 'html'
      : 'text';

  return { path, byteLength: bytes.length, isBinary: false, previewKind, text, imageMime: null };
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isStaleRevisionError(error: unknown): boolean {
  if (error instanceof ApiRequestError) {
    return error.status === 409 || error.code === 'stale_draft_revision';
  }
  if (error && typeof error === 'object') {
    const e = error as { status?: unknown; code?: unknown };
    return e.status === 409 || e.code === 'stale_draft_revision';
  }
  return false;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export function computeLineDiff(baseText: string, localText: string): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const part of diffLines(baseText, localText)) {
    const kind: DiffRow['kind'] = part.added ? 'added' : part.removed ? 'removed' : 'same';
    const lines = part.value.replace(/\n$/, '').split('\n');
    for (const line of lines) {
      rows.push({ kind, text: line });
    }
  }
  return rows;
}
