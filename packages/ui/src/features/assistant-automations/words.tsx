/** What a card says of an automation. */
import { Fragment, type ReactNode } from 'react';
import { diffWordsWithSpace } from 'diff';
import type { AutomationDefinition } from '@qlan-ro/mainframe-types';
import { visibleText } from '@/features/chat/gates/visible-text';
import { CLOCK } from '@/features/automations/domain/moments';
import { summarizeTrigger } from '@/features/automations/domain/trigger-summary';

/** The one question it asks, with nothing hidden in it. Undefined when it does more. */
export function questionOf({ steps: [step, more] }: AutomationDefinition): string | undefined {
  if (more || step?.kind !== 'ask_agent') return undefined;
  return visibleText(step.prompt.map((part) => (typeof part === 'string' ? part : '…')).join(''));
}

export const whenOf = ({ triggers }: AutomationDefinition) =>
  triggers.map((trigger) => summarizeTrigger(trigger, CLOCK)).join(', ') || 'By hand';

/** The line goes through the words, not through the space around them. */
function Old({ children: text }: { children: string }) {
  const words = text.trim();
  const [left, right] = text.split(words);
  return (
    <>
      {left}
      <del className="text-muted-foreground">{words}</del>
      {right}
    </>
  );
}
const New = ({ children }: { children: ReactNode }) => (
  <ins className="font-medium text-foreground no-underline">{children}</ins>
);

type Piece = { kept: string } | { old: string; new: string };

/** What stays and what is replaced, in order. Words changed side by side are one piece. Undefined when little stays. */
function pieces(before: string, after: string): Piece[] | undefined {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: 200 });
  const found: Piece[] = [];
  let kept = 0;
  parts?.forEach(({ added, removed, value }, i) => {
    const last = found[found.length - 1];
    const change = last && 'old' in last ? last : undefined;
    if (added || removed) {
      const piece = change ?? { old: '', new: '' };
      piece[added ? 'new' : 'old'] += value;
      if (!change) found.push(piece);
    } else if (change && !value.trim() && i < parts.length - 1) {
      change.old += value;
      change.new += value;
    } else {
      kept += value.trim().length;
      found.push({ kept: value });
    }
  });
  return kept && kept >= Math.min(before.length, after.length) / 3 ? found : undefined;
}

/** Text with what changes in it. */
export function Changed({ before = '', after }: { before?: string; after: string }) {
  if (!before || before === after) return after;
  return (pieces(before, after) ?? [{ old: before, new: after }]).map((piece, i) =>
    'kept' in piece ? (
      piece.kept
    ) : (
      <Fragment key={i}>
        {piece.old.trim() && <Old>{piece.old}</Old>}
        {piece.old.trim() && piece.new.trim() && !/\s$/.test(piece.old) && !/^\s/.test(piece.new) && ' '}
        {piece.new.trim() && <New>{piece.new}</New>}
      </Fragment>
    ),
  );
}
