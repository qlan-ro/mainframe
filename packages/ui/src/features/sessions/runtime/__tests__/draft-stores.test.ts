import { expect, it } from 'vitest';
import { getDraftConfig, patchDraftConfig, setDraftConfig } from '../draft-config';
import { IDLE_INITIALIZATION, useNewThreadReady } from '../new-thread-ready-store';

it('patches a draft that exists, and neither creates one nor touches another', () => {
  setDraftConfig('__LOCALID_x', { projectId: 'p1', adapterId: 'claude', effort: 'medium' });
  setDraftConfig('__LOCALID_y', { projectId: 'p2', adapterId: 'codex' });
  const before = getDraftConfig('__LOCALID_x');
  const other = getDraftConfig('__LOCALID_y');

  patchDraftConfig('__LOCALID_x', { model: 'opus', ultracode: true });
  patchDraftConfig('__LOCALID_z', { model: 'opus' });

  expect(getDraftConfig('__LOCALID_x')).toEqual({ ...before, model: 'opus', ultracode: true });
  expect(getDraftConfig('__LOCALID_x')).not.toBe(before);
  expect(getDraftConfig('__LOCALID_y')).toBe(other);
  expect(getDraftConfig('__LOCALID_z')).toBeUndefined();
});

// A fresh value on every read re-rendered ChatSurface until React threw #185.
it('keeps the identity of an idle initialization and of an unchanged ready set', () => {
  const ready = useNewThreadReady.getState;
  expect(ready().getInitialization('unknown')).toBe(IDLE_INITIALIZATION);
  ready().markReady('__LOCALID_a');
  const { readyIds } = ready();
  ready().markReady('__LOCALID_a');
  expect(ready().readyIds).toBe(readyIds);
});
