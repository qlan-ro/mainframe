import { parseFileHref } from '@/lib/files/file-href';
import { isHtmlFile } from '@/lib/files/file-ref';
import { imageMimeForPath } from '@/lib/files/local-image';

const MAX_FILES = 3;
const FENCE = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1`*$/gm;
const DRAWN_IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
const FILE = /[^\s"'“”‘’<>()[\]`*|]+\.(?:html?|png|jpe?g|gif|webp)(?![\w-]|\.\w)/gi;

/** A file the chat can show: an HTML page or an image. */
export const isShownFile = (path: string) => isHtmlFile(path) || imageMimeForPath(path) !== null;

export const fileName = (path: string) => path.split('/').pop() || path;

/** The last few files a reply names, in its order. Whether they exist is known once they are read. */
export function mentionedFiles(markdown: string): string[] {
  const text = markdown.replace(FENCE, '').replace(DRAWN_IMAGE, '');
  const paths = [...text.matchAll(FILE)].flatMap(([token]) => parseFileHref(token, 'bare')?.path ?? []);
  return [...new Set(paths)].slice(-MAX_FILES);
}
