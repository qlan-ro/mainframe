/**
 * A user prompt's resource links, read in place: each run of text and
 * `resource_link` blocks becomes one Markdown text block, so the bubble that
 * renders a message's text shows every link where it was typed. The spacing
 * and escaping match the daemon's text for the agent, which is also what a
 * transcript reloaded from the provider's own history holds.
 */
import type { ContentBlock } from '@qlan-ro/mainframe-types';

const WORD_START = /^[\p{Alphabetic}\p{N}]/u;
const WORD_END = /[\p{Alphabetic}\p{N}]$/u;

export function inlineResourceLinks(blocks: readonly ContentBlock[]): readonly ContentBlock[] {
  if (!blocks.some((block) => block.type === 'resource_link')) return blocks;
  const out: ContentBlock[] = [];
  let run: string | null = null;
  let afterLink = false;
  for (const block of blocks) {
    if (block.type === 'text') {
      if (!block.text) continue;
      run = (run ?? '') + (afterLink && WORD_START.test(block.text) ? ' ' : '') + block.text;
      afterLink = false;
    } else if (block.type === 'resource_link') {
      const spaced: boolean = afterLink || WORD_END.test(run ?? '');
      run = (run ?? '') + (spaced ? ' ' : '') + markdownLink(block.title ?? block.name, block.uri);
      afterLink = true;
    } else {
      if (run !== null) out.push({ type: 'text', text: run });
      out.push(block);
      run = null;
      afterLink = false;
    }
  }
  if (run !== null) out.push({ type: 'text', text: run });
  return out;
}

function markdownLink(label: string, uri: string): string {
  const text = label.replace(/[\\[\]]/g, '\\$&');
  const target = /[\s()<>]/.test(uri) ? `<${uri.replace(/[\\<>]/g, '\\$&')}>` : uri;
  return `[${text}](${target})`;
}
