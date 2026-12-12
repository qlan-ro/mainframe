import { expect, it } from 'vitest';
import { EditorSelection, EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { applyValueUpdate, externalValueUpdate } from '../apply-value-update';

/** A view over a real EditorState, so CM6 applies and validates every dispatched spec. */
function makeView(doc: string, cursor: number) {
  let state = EditorState.create({ doc, selection: EditorSelection.single(cursor) });
  const updates: { spec: TransactionSpec; transaction: Transaction }[] = [];
  const scrollWrites: number[] = [];
  const view = {
    get state() {
      return state;
    },
    scrollDOM: {
      get scrollTop() {
        return 42;
      },
      set scrollTop(value: number) {
        scrollWrites.push(value);
      },
    },
    dispatch(spec: TransactionSpec) {
      const transaction = state.update(spec);
      updates.push({ spec, transaction });
      state = transaction.state;
    },
  } as unknown as EditorView;
  return { view, updates, scrollWrites };
}

// A whole-document change would map CM6's scroll anchor to 0, so the span has to stay minimal.
it.each([
  ['a changed middle line', 'line1\nline2\nline3', 'line1\nCHANGED\nline3', { from: 6, to: 11, insert: 'CHANGED' }],
  ['a shrink whose prefix and suffix could overlap', 'aa', 'a', { from: 1, to: 2, insert: '' }],
  ['a growth whose prefix and suffix could overlap', 'a', 'aa', { from: 1, to: 1, insert: 'a' }],
  ['an update to the empty string', 'some content', '', { from: 0, to: 12, insert: '' }],
])('dispatches one minimal external change for %s', (_name, before, after, changes) => {
  const { view, updates, scrollWrites } = makeView(before, 0);
  applyValueUpdate(view, after);
  expect(view.state.doc.toString()).toBe(after);
  expect(updates).toHaveLength(1);
  expect(updates[0]!.spec.changes).toEqual(changes);
  expect(updates[0]!.transaction.annotation(externalValueUpdate)).toBe(true);
  expect(scrollWrites).toEqual([]);
});

it.each([
  ['shifts past an insertion before it', 'AAA\nBBB', 7, 'AAAX\nBBB', 8],
  ['collapses to the start of a removed span around it', 'hello world', 8, 'hello', 5],
])('leaves the cursor to CM6: it %s', (_name, before, cursor, after, expected) => {
  const { view, updates } = makeView(before, cursor);
  applyValueUpdate(view, after);
  expect(updates[0]!.spec.selection).toBeUndefined();
  expect(view.state.selection.main.anchor).toBe(expected);
});

it('dispatches nothing when the value is unchanged', () => {
  const { view, updates } = makeView('same value', 0);
  applyValueUpdate(view, 'same value');
  expect(updates).toEqual([]);
});
