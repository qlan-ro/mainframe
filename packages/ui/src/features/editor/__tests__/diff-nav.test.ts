import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { StateEffect } from '@codemirror/state';
import type { MergeView, Chunk } from '@codemirror/merge';
import { setActiveMergeView, nextChange, prevChange } from '../diff-nav';

type DispatchedTx = { selection?: { anchor: number }; effects?: StateEffect<unknown> };
type Range = { fromB: number; toB: number };

function activate(doc: string, chunks: Range[], cursor: number): DispatchedTx[] {
  const dispatched: DispatchedTx[] = [];
  const b = {
    state: EditorState.create({ doc, selection: { anchor: cursor } }),
    dispatch: (tx: DispatchedTx) => dispatched.push(tx),
  };
  setActiveMergeView({ b, chunks: chunks as unknown as Chunk[] } as unknown as MergeView);
  return dispatched;
}

const DOC = 'line1\nline2\nline3\n';
const CHUNKS = [
  { fromB: 0, toB: 5 },
  { fromB: 6, toB: 11 },
  { fromB: 12, toB: 17 },
];

describe('diff-nav', () => {
  it('does nothing once the merge view is unregistered', () => {
    const dispatched = activate(DOC, CHUNKS, 0);
    setActiveMergeView(null);
    nextChange();
    prevChange();
    expect(dispatched).toEqual([]);
  });

  it.each([
    { name: 'next picks the first chunk after the cursor', go: nextChange, cursor: 0, expected: 6 },
    { name: 'next wraps to the first chunk past the end', go: nextChange, cursor: DOC.length, expected: 0 },
    { name: 'prev picks the last chunk before the cursor', go: prevChange, cursor: 9, expected: 6 },
    { name: 'prev wraps to the last chunk before the start', go: prevChange, cursor: 0, expected: 12 },
  ])('$name', ({ go, cursor, expected }) => {
    const dispatched = activate(DOC, CHUNKS, cursor);
    go();
    expect(dispatched[dispatched.length - 1]?.selection?.anchor).toBe(expected);
  });

  it('scrolls over the chunk’s full fromB..toB range on both axes, not just its start column', () => {
    // scrollIntoView: true collapses the target to the start column, clipping long changed lines.
    const dispatched = activate('line1\nline2 is a long changed line\nline3\n', [{ fromB: 6, toB: 34 }], 0);
    nextChange();
    const target = (dispatched[dispatched.length - 1]?.effects as unknown as { value: Record<string, unknown> }).value;
    expect(target).toMatchObject({ range: { from: 6, to: 34 }, x: 'nearest', y: 'nearest' });
  });
});
