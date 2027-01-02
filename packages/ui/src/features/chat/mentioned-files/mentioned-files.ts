import { parseFileHref } from '@/lib/files/file-href';

const MAX_PAGES = 3;
const FENCE = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1`*$/gm;
const DRAWN_IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
const LINK_LABEL = /\[[^[\]]*\]\(/g;
/** A target in angle brackets may hold spaces. */
const PAGE = /\(<([^<>\n]+\.html?)(?::\d+(?::\d+)?|#[^<>\n]*)?>|[^\s"'“”‘’<>()[\]`*|]+\.html?(?![\w-]|\.\w)/gi;

export const fileName = (path: string) => path.split('/').pop() || path;

/** The last few HTML pages a reply names, in its order. Whether they exist is known once they are read. */
export function mentionedPages(markdown: string): string[] {
  const text = markdown.replace(FENCE, '').replace(DRAWN_IMAGE, '').replace(LINK_LABEL, '(');
  const paths = [...text.matchAll(PAGE)].flatMap(
    ([token, target]) => parseFileHref(target ?? token, 'bare')?.path ?? [],
  );
  return [...new Set(paths)].slice(-MAX_PAGES);
}
