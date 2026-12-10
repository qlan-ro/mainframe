import { describe, it, expect } from 'vitest';
import { cyclePermission, permissionLabel } from '../permission-modes';

describe('cyclePermission (C12)', () => {
  it('steps Auto down to Interactive', () => {
    expect(cyclePermission('auto')).toBe('default');
  });
});

describe('permissionLabel', () => {
  it('never shows a raw wire string it does not know as anything but itself', () => {
    expect(permissionLabel('plan' as never)).toBe('plan');
  });
});
