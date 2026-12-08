import { describe, it, expect } from 'vitest';
import { visibleRows } from '../session-tree';

describe('visibleRows', () => {
  const rows = [
    { id: 'p', relation: 'root' },
    { id: 't', relation: 'task', parentId: 'p' },
    { id: 'tf', relation: 'fork', parentId: 't' },
    { id: 'f', relation: 'fork', parentId: 'p' },
  ];

  it('hides task rows, and anything nested in them, until their parent is expanded', () => {
    expect(visibleRows(rows, new Set()).map((r) => r.id)).toEqual(['p', 'f']);
  });

  it('shows the task rows once expanded', () => {
    expect(visibleRows(rows, new Set(['p'])).map((r) => r.id)).toEqual(['p', 't', 'tf', 'f']);
  });
});
