import { it, expect, afterEach } from 'vitest';
import {
  getDraftConfig,
  setDraftConfig,
  clearDraftConfig,
  patchDraftConfig,
  useDraftConfigStore,
} from '../draft-config';

afterEach(() => {
  clearDraftConfig('__LOCALID_x');
  clearDraftConfig('__LOCALID_y');
  clearDraftConfig('__LOCALID_z');
});

it("patchDraftConfig merges a partial update onto an existing draft, is a no-op with no existing draft, and only churns the patched id's object ref", () => {
  setDraftConfig('__LOCALID_x', {
    projectId: 'p1',
    adapterId: 'claude',
    permissionMode: 'default',
    effort: 'medium',
    fast: true,
  });
  setDraftConfig('__LOCALID_y', { projectId: 'p2', adapterId: 'codex', permissionMode: 'default' });

  const beforeX = getDraftConfig('__LOCALID_x');
  const beforeY = getDraftConfig('__LOCALID_y');
  const beforeMapRefY = useDraftConfigStore.getState().drafts.get('__LOCALID_y');

  patchDraftConfig('__LOCALID_x', { model: 'claude-3-opus', ultracode: true });

  const afterX = getDraftConfig('__LOCALID_x');
  expect(afterX).toEqual({
    projectId: 'p1',
    adapterId: 'claude',
    permissionMode: 'default',
    effort: 'medium',
    fast: true,
    model: 'claude-3-opus',
    ultracode: true,
  });
  // Reactivity: the patched id gets a new object ref; untouched ids don't churn.
  expect(afterX).not.toBe(beforeX);
  expect(getDraftConfig('__LOCALID_y')).toBe(beforeY);
  expect(useDraftConfigStore.getState().drafts.get('__LOCALID_y')).toBe(beforeMapRefY);

  patchDraftConfig('__LOCALID_z', { model: 'claude-3-opus' });
  expect(getDraftConfig('__LOCALID_z')).toBeUndefined();
});
