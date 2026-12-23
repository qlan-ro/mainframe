/** The agent's markdown as words a voice can say: blocks without code, links by name. */
import { VOICE_APPEND_MAX_TOKENS } from './limits';

export const CODE_BLOCK = 'Code block.';

const FENCE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(`{3,}|~{3,})/;
const INDENTED_CODE = /^(?: {4}|\t)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-*:?\s*)*$/;
const LINE_START = /^\s*(?:[-*+]\s|\d+[.)]\s|\||#{1,6}\s)/;

interface Block {
  readonly text: string;
  readonly code: boolean;
}

/** Splits at blank lines and around fences. The last block is unfinished until the text is. */
function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let fence: string | null = null;
  const flush = (code: boolean) => {
    if (lines.length) blocks.push({ text: lines.join('\n'), code });
    lines = [];
  };
  for (const line of markdown.split('\n')) {
    const mark = FENCE.exec(line)?.[1];
    if (fence !== null) {
      lines.push(line);
      const closes = mark?.startsWith(fence) && line.trim() === mark;
      if (!closes) continue;
      flush(true);
      fence = null;
    } else if (mark) {
      flush(false);
      fence = mark;
      lines.push(line);
    } else if (line.trim()) lines.push(line);
    else flush(false);
  }
  flush(fence !== null);
  return blocks;
}

function hostOf(url: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\/(?:www\.)?([^/?#:\s]+)/i.exec(url)?.[1] ?? 'link';
}

function withoutMarkup(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<((?:https?|mailto|file):[^>\s]+)>/gi, '$1')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/!?\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/\b(?:https?|file):\/\/[^\s<>)\]]*[^\s<>)\].,;:!?'"]/gi, hostOf)
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, '$1')
    .replace(/(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, '$1');
}

/** Inline code keeps its exact characters, so a name like `__init__` is not read as emphasis. */
function inline(text: string): string {
  const code: string[] = [];
  const held = text.replace(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, (_, _ticks: string, body: string) => {
    code.push(body.trim());
    return `\u0000${code.length - 1}\u0000`;
  });
  return withoutMarkup(held).replace(/\u0000(\d+)\u0000/g, (_, at: string) => code[Number(at)] ?? '');
}

function lineText(line: string): string {
  const bare = line.replace(/^\s*(?:>\s?)+/, '').replace(/^\s*#{1,6}\s+/, '');
  const item = bare.replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '');
  if (!/^\s*\|/.test(item)) return item.trim();
  const cells = item
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|');
  return cells
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(', ');
}

const silent = (line: string) =>
  TABLE_RULE.test(line) || /^\s*(?:[-*_]\s*){3,}$/.test(line) || /^\s*\[[^\]]+\]:\s*\S+/.test(line);

function speak({ text, code }: Block): string {
  const lines = text.split('\n');
  if (code || (lines.every((line) => INDENTED_CODE.test(line)) && !LIST_ITEM.test(lines[0]!))) return CODE_BLOCK;
  let spoken = '';
  for (const line of lines) {
    if (silent(line)) continue;
    // A line wrapped inside a sentence is read on; a list item, row or heading starts afresh.
    spoken += (spoken ? (LINE_START.test(line) ? '\n' : ' ') : '') + lineText(line);
  }
  return inline(spoken).trim();
}

/** Reads each paragraph of each reply once, however often the reply is reported again. */
export class ReplyReader {
  private readonly read = new Map<string, number>();

  /** The paragraphs finished since the last call. */
  take(reply: { readonly id: string; readonly text: string; readonly done: boolean }): string[] {
    const blocks = blocksOf(reply.text);
    const open = !reply.done && !/\n[ \t]*\n\s*$/.test(reply.text);
    // A fence still open can hold blank lines of its own.
    const unfinished = !reply.done && (open || isOpenFence(blocks[blocks.length - 1]));
    const finished = unfinished ? blocks.slice(0, -1) : blocks;
    const from = this.read.get(reply.id) ?? 0;
    if (finished.length <= from) return [];
    this.read.set(reply.id, finished.length);
    return finished
      .slice(from)
      .map(speak)
      .filter((text) => text !== '');
  }
}

function isOpenFence(block: Block | undefined): boolean {
  if (!block?.code) return false;
  const lines = block.text.split('\n');
  const mark = FENCE.exec(lines[0]!)?.[1];
  const last = lines[lines.length - 1]!.trim();
  return lines.length < 2 || !mark || !last.startsWith(mark) || /[^`~]/.test(last);
}

const SPLITS = [/(?<=[.!?…]["')\]]*\s)|(?<=[。！？\n])/u, /(?<=\s)/u, /(?:)/u] as const;
const byteLength = (text: string) => new TextEncoder().encode(text).length;

function pack(text: string, level: number): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const unit of text.split(SPLITS[level]!)) {
    if (byteLength(piece + unit) <= VOICE_APPEND_MAX_TOKENS) {
      piece += unit;
      continue;
    }
    if (piece) pieces.push(piece);
    const parts = level < SPLITS.length - 1 ? pack(unit, level + 1) : [unit];
    piece = parts.pop() ?? '';
    pieces.push(...parts);
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/**
 * Splits text for the voice model, at sentence ends where it can. A token is at least one byte, so
 * counting bytes keeps every piece within the token limit in any language without a tokenizer.
 */
export function voicePieces(text: string): string[] {
  return pack(text, 0)
    .map((piece) => piece.trim())
    .filter(Boolean);
}
