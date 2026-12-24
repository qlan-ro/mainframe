/** The agent's markdown as words a voice can say: blocks without code, links by name. */
import { VOICE_APPEND_MAX_TOKENS } from './limits';

export const CODE_BLOCK = 'Code block.';

const FENCE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(`{3,}|~{3,})/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const CODE_INDENT = 4;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-*:?\s*)*$/;
const LINE_START = /^\s*(?:[-*+]\s|\d+[.)]\s|\||#{1,6}\s)/;

interface Block {
  readonly text: string;
  readonly fenced: boolean;
  /** Code by its indentation, counted from the list item it belongs to. */
  readonly indented: boolean;
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].replace(/\t/g, ' '.repeat(CODE_INDENT)).length;

/** The list items still open at a line, each as the column its own text starts in. */
class OpenItems {
  private columns: number[] = [];

  /** Reads a block's lines, and says whether the block is indented code. */
  read(lines: readonly string[]): boolean {
    this.leave(indentOf(lines[0]!));
    const code = (this.columns[this.columns.length - 1] ?? 0) + CODE_INDENT;
    if (!LIST_ITEM.test(lines[0]!) && lines.every((line) => indentOf(line) >= code)) return true;
    for (const line of lines) {
      const item = LIST_ITEM.exec(line)?.[0];
      if (item === undefined) continue;
      this.leave(indentOf(line));
      this.columns.push(item.length);
    }
    return false;
  }

  private leave(indent: number): void {
    this.columns = this.columns.filter((column) => column <= indent);
  }
}

/** Splits at blank lines and around fences. The last block is unfinished until the text is. */
function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let fence: string | null = null;
  const items = new OpenItems();
  const flush = (fenced: boolean) => {
    if (lines.length)
      blocks.push({
        text: lines.join('\n'),
        fenced,
        indented: items.read(fenced ? lines.slice(0, 1) : lines) && !fenced,
      });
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

function speak({ text, fenced, indented }: Block): string {
  if (fenced || indented) return CODE_BLOCK;
  let spoken = '';
  for (const line of text.split('\n')) {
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
  if (!block?.fenced) return false;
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
