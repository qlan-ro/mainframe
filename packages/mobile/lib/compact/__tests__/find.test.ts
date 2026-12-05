import { describe, expect, it } from 'vitest';
import { buildTurnPresentation } from '../build-turn-presentation';
import { resolveFind, turnHoldsItem } from '../find';
import { final, message, scope, text, user, work, source } from './fixtures';

const model = buildTurnPresentation(
  [
    user('u'),
    message('m1', [
      text('Looking', [source('c1', { phase: 'commentary' })], { itemId: 'item-c1', key: '["item-c1",0]' }),
      work('t1', 'Read', { file_path: 'a.ts' }),
    ]),
    message('m2', [work('t2', 'Edit', { file_path: 'a.ts' })]),
    message('m3', [final('Done.', {}, 'item-final')]),
  ],
  scope,
);
const open = () => true;
const folded = () => false;

describe('where a find hit lands', () => {
  it('lands on the unit that shows the item when the work is open', () => {
    expect(resolveFind(model, open, 'm2', 't2')).toEqual({ rowId: 'm1', slotted: true });
    expect(resolveFind(model, open, 'm3', 'item-final')).toEqual({ rowId: 'm3', slotted: true });
  });

  it("lands on the turn's header row when the work is folded", () => {
    expect(resolveFind(model, folded, 'm2', 't2')).toEqual({ rowId: 'm1', slotted: true });
    expect(resolveFind(model, folded, 'm1', 'item-c1')).toEqual({ rowId: 'm1', slotted: true });
    expect(resolveFind(model, folded, 'm3', 'item-final')).toEqual({ rowId: 'm3', slotted: true });
    const turn = [...model.turns.values()][0]!;
    expect(turnHoldsItem(model, turn, 't2')).toBe(true);
    expect(turnHoldsItem(model, turn, 'item-final')).toBe(false);
  });

  it('lands a message-only hit on the row that now draws that message', () => {
    expect(resolveFind(model, open, 'm2')).toEqual({ rowId: 'm1', slotted: false });
    expect(resolveFind(model, open, 'u')).toEqual({ rowId: 'u', slotted: false });
    expect(resolveFind(model, open, 'unknown')).toEqual({ rowId: 'unknown', slotted: false });
  });
});
