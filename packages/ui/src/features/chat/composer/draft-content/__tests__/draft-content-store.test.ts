import { beforeEach, describe, expect, it } from 'vitest';
import {
  draftItemsOf,
  forgetSentCaptures,
  holdSentCaptures,
  restoreSentCapture,
  useDraftContent,
  type DraftCapture,
  type NewDraftItem,
} from '../draft-content-store';

const CODE: NewDraftItem = {
  kind: 'code',
  filePath: 'src/quota.rs',
  startLine: 3,
  endLine: 5,
  lineContent: 'let a = 1;',
  note: '',
};
const SHOT = { kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,AA', note: 'n' } as const;
const capture = (id: string): DraftCapture => ({ ...SHOT, id });
const store = () => useDraftContent.getState();
const kinds = (threadId: string) => draftItemsOf(threadId).map((item) => item.kind);

beforeEach(() => useDraftContent.setState({ byThread: {} }));

describe('useDraftContent', () => {
  it('keeps each draft its own items, in the order they were added', () => {
    store().add('t1', [CODE]);
    store().add('t2', [SHOT]);
    store().add('t1', [SHOT]);
    expect([kinds('t1'), kinds('t2'), kinds('t3')]).toEqual([['code', 'capture'], ['capture'], []]);
    store().clear('t1');
    expect([kinds('t1'), kinds('t2')]).toEqual([[], ['capture']]);
  });

  it('changes or removes one of two equal items added at once', () => {
    store().add('t1', [SHOT, SHOT]);
    const [first, second] = draftItemsOf('t1');
    store().setNote('t1', first!.id, 'changed');
    expect(draftItemsOf('t1')).toEqual([{ ...first, note: 'changed' }, second]);
    store().remove('t1', first!.id);
    expect(draftItemsOf('t1')).toEqual([second]);
  });
});

describe('captures a send has taken', () => {
  it('return to the draft they came from once, whole, ahead of what was added since', () => {
    holdSentCaptures('t1', [capture('c1')]);
    store().add('t1', [CODE]);
    expect([restoreSentCapture('c1'), restoreSentCapture('c1')]).toEqual([true, true]);
    expect(kinds('t1')).toEqual(['capture', 'code']);
    expect(draftItemsOf('t1')[0]).toEqual(capture('c1'));
    expect(draftItemsOf('t2')).toEqual([]);
  });

  it('are let go once the send went through, and a file was never one', () => {
    holdSentCaptures('t1', [capture('c3')]);
    forgetSentCaptures(['c3']);
    expect([restoreSentCapture('c3'), restoreSentCapture('some-file')]).toEqual([false, false]);
    expect(draftItemsOf('t1')).toEqual([]);
  });
});
