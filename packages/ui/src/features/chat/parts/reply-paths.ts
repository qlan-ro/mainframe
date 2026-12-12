import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { visitParents, SKIP } from 'unist-util-visit-parents';
import { parseFileHref } from '@/lib/files/file-href';

export const REPLY_PATHS = 'data-reply-paths';

export const remarkReplyPaths: Plugin<[], Root> = () => (tree) => {
  visitParents(tree, (node) => {
    if (node.type === 'link' || node.type === 'linkReference' || node.type === 'smartActionText') return SKIP;
    if (node.type !== 'text' && node.type !== 'inlineCode') return;
    if (!node.value.includes('/')) return;
    node.data = {
      ...node.data,
      hName: node.type === 'text' ? 'span' : 'code',
      hProperties: { [REPLY_PATHS]: true },
    };
  });
};

const TOKEN = /(?<=^|[\s([{"'“‘<])[^\s()[\]{}"'“”‘’<>]+/gu;
const LOCAL_URL = /^file:\/\/(?:localhost)?\//;
const EXTENSION = /[^/.]\.[\w-]+$/u;

function candidate(label: string, inline: boolean) {
  if (!label.includes('/')) return null;
  if (/^file:/i.test(label) && !LOCAL_URL.test(label)) return null;
  const target = parseFileHref(label);
  if (!target || target.path.endsWith('/')) return null;
  const path = target.path;
  if (LOCAL_URL.test(path) || path.startsWith('~/')) return target;
  if (path.startsWith('//')) return null;
  if (path.startsWith('/')) return path.includes('/', 1) || EXTENSION.test(path) ? target : null;
  return inline && /^[\p{L}\p{N}_.@+%-]+\//u.test(label) && EXTENSION.test(path) ? target : null;
}

export function* replyPaths(text: string, inline: boolean) {
  for (const match of text.matchAll(TOKEN)) {
    let end = match[0].length;
    while (end && '.,;:!?…'.includes(match[0][end - 1]!)) end--;
    const label = match[0].slice(0, end);
    const target = candidate(label, inline);
    if (target) yield { start: match.index, label, target };
  }
}
