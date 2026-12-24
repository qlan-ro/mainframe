/**
 * Renders a picked trigger item as literal text (`<prefix><id>`) — no chip
 * round-trip. The engine's own `insertDirective` (see
 * `@/components/trigger-engine/selection.ts`) owns the trailing-space /
 * reopen-for-drill-down behavior via `TriggerConfig.closeOnInsert`, so these
 * formatters only ever serialize.
 */
import type { DirectiveFormatter, TriggerItem } from '@/components/trigger-engine/types';

import { isBotMentionType } from '../bot-mention-items';

export function literalDirectiveFormatter(prefix: string): DirectiveFormatter {
  return { serialize: (item) => `${prefix}${item.id}` };
}

/**
 * `@`-mention formatter. A directory serializes to `@<path>/` — paired with
 * `shouldCloseTriggerOnInsert` below (`closeOnInsert: false` for it), which
 * keeps the `@` token open so the popover re-lists that directory.
 *
 * A path containing whitespace is quoted, `@"my dir/a b.ts"` — the Claude
 * CLI's form. A directory leaves the quote open (`@"my dir/`) so the trigger
 * engine keeps the token alive across its spaces for drill-down.
 *
 * A session serializes to the bare `@<label>` — the draft spelling. The
 * `session[…]` scaffolding the wire body needs would otherwise sit on screen
 * while typing, since the composer overlay shows a token verbatim;
 * `expandSessionMentions` puts it back at submit (see `session-mention.ts`).
 * `resolveSessionLabel` lets the composer hand back the draft-unique label it
 * will record the transcript path under, so the token and the reference line
 * agree.
 */
export function mentionDirectiveFormatter(resolveSessionLabel?: (item: TriggerItem) => string): DirectiveFormatter {
  return {
    serialize: (item) => {
      if (isBotMentionType(item.type)) return `@${item.label}`;
      if (item.type === 'session') return `@${resolveSessionLabel?.(item) ?? item.label}`;
      const isDir = item.type === 'directory';
      if (!/\s/u.test(item.id)) return isDir ? `@${item.id}/` : `@${item.id}`;
      return isDir ? `@"${item.id}/` : `@"${item.id}"`;
    },
  };
}

/**
 * Whether the trigger closes after this item is inserted — false for a
 * directory (kept open for drill-down), true for everything else. Passed
 * directly as `TriggerConfig.closeOnInsert` (see `ComposerTriggers.tsx`).
 */
export function shouldCloseTriggerOnInsert(item: TriggerItem): boolean {
  return item.type !== 'directory';
}
