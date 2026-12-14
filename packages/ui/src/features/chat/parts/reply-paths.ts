import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { visitParents, SKIP } from 'unist-util-visit-parents';
import { parseFileHref, startsWithRouteSegment } from '@/lib/files/file-href';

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

const TOKEN = /(?<=^|[\s"'“‘<])(?:[^\s"'“”‘’<>]|(?<=[\p{L}\p{N}])['’](?=[\p{L}\p{N}]))+/gu;
const RELATIVE = /^[\p{L}\p{N}_.@+%’'-]+\//u;
const LOCAL_URL = /^file:\/\/(?:localhost)?\//;
const EXTENSION = /[^/.]\.[\w-]+$/u;

function candidate(label: string, inline: boolean) {
  if (!label.includes('/')) return null;
  if (/^file:/i.test(label) && !LOCAL_URL.test(label)) return null;
  const target = parseFileHref(label, 'bare');
  if (!target || target.path.endsWith('/')) return null;
  const path = target.path;
  if (LOCAL_URL.test(path) || path.startsWith('~/')) return target;
  if (path.startsWith('//')) return null;
  if (path.startsWith('/')) return path.includes('/', 1) || EXTENSION.test(path) ? target : null;
  return inline && (RELATIVE.test(label) || startsWithRouteSegment(label)) && EXTENSION.test(path) ? target : null;
}

function pathLabel(token: string) {
  let offset = 0;
  while (offset < token.length && '([{'.includes(token[offset]!) && !startsWithRouteSegment(token.slice(offset)))
    offset++;
  const closing: string[] = [];
  let end = token.length;
  for (let i = offset; i < token.length; i++) {
    const char = token[i]!;
    const open = '([{'.indexOf(char);
    if (open !== -1) closing.push(')]}'[open]!);
    else if (')]}'.includes(char) && closing.pop() !== char) {
      end = i;
      break;
    }
  }
  while (end && '.,;:!?…'.includes(token[end - 1]!)) end--;
  return { offset, label: token.slice(offset, end) };
}

export function* replyPaths(text: string, inline: boolean) {
  for (const match of text.matchAll(TOKEN)) {
    if (!match[0].includes('/')) continue;
    const { offset, label } = pathLabel(match[0]);
    const target = candidate(label, inline);
    if (target) yield { start: match.index + offset, label, target };
  }
}
