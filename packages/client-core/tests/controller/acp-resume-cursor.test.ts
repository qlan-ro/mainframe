import { expect, it } from 'vitest';
import type { MainframeCapabilities, ReplayCursor, RevisionCursor } from '@qlan-ro/mainframe-types';
import { ResumeCursorTracker } from '../../src/controller/acp-resume-cursor';

const BOTH = { revisionCursors: true, replayComplete: true };
const E1 = { epoch: 'e1', revision: 4 };

function tracker({ item, cursor }: { item?: string; cursor?: RevisionCursor }) {
  const cursors = new ResumeCursorTracker();
  if (item) cursors.recordSettledItem(item);
  cursors.commitReplyCursor(cursor);
  return cursors;
}

const START: ReplayCursor = { type: 'start' };
const ITEM: ReplayCursor = { type: 'item', itemId: 'm1' };
it.each<[string, { item?: string; cursor?: RevisionCursor }, MainframeCapabilities | null, ReplayCursor]>([
  ['nothing known, no capabilities', {}, null, START],
  ['nothing known, a legacy daemon', {}, {}, START],
  ['nothing known, a revision daemon', {}, BOTH, START],
  ['a settled item, a legacy daemon', { item: 'm1' }, {}, ITEM],
  ['a settled item, replayComplete alone', { item: 'm1' }, { replayComplete: true }, ITEM],
  // An item cursor drops edits to the settled item and everything before it.
  ['a settled item, a revision daemon', { item: 'm1' }, BOTH, START],
  ['both cursors, a revision daemon', { item: 'm1', cursor: E1 }, BOTH, { type: 'revision', ...E1 }],
  ['both cursors, revisionCursors alone', { item: 'm1', cursor: E1 }, { revisionCursors: true }, ITEM],
])('resumes with %s', (_name, known, capabilities, expected) => {
  expect(tracker(known).nextReplayFrom(capabilities)).toEqual(expected);
});

it('a reply cursor replaces the durable one, across epochs; a reply without one leaves it; clearing drops it', () => {
  const cursors = tracker({ item: 'm1', cursor: E1 });
  cursors.commitReplyCursor(null);
  cursors.commitReplyCursor(undefined);
  expect(cursors.getDurableCursor()).toEqual(E1);
  cursors.commitReplyCursor({ epoch: 'e2', revision: 0 });
  expect(cursors.getDurableCursor()).toEqual({ epoch: 'e2', revision: 0 });
  cursors.clearDurableCursor();
  expect(cursors.getDurableCursor()).toBeNull();
  expect(cursors.nextReplayFrom({})).toEqual(ITEM);
});

it.each<[string, RevisionCursor | undefined, RevisionCursor, RevisionCursor | null]>([
  ['advances within its epoch', E1, { epoch: 'e1', revision: 5 }, { epoch: 'e1', revision: 5 }],
  ['never goes back', E1, { epoch: 'e1', revision: 2 }, E1],
  ['is dropped, not replaced, by another epoch', E1, { epoch: 'e2', revision: 0 }, null],
  ['is not started', undefined, E1, null],
])('a cursor notification: the durable cursor %s', (_name, cursor, notified, expected) => {
  const cursors = tracker({ cursor });
  cursors.advanceFromNotification(notified);
  expect(cursors.getDurableCursor()).toEqual(expected);
});
