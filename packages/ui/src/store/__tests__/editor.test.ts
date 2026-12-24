import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../editor';

function store() {
  return useEditorStore.getState();
}

beforeEach(() => {
  useEditorStore.setState({ buffers: new Map(), viewStates: new Map(), revealTargets: new Map() });
});

it('overwrites a buffer, clears its dirty flag on save, and removes it', () => {
  store().setBuffer('/a.ts', 'v1', false);
  store().setBuffer('/a.ts', 'v2', true);
  expect(store().getBuffer('/a.ts')).toMatchObject({ value: 'v2', dirty: true });
  store().setBuffer('/a.ts', 'v2', false);
  expect(store().getBuffer('/a.ts')?.dirty).toBe(false);
  store().clearBuffer('/a.ts');
  expect(store().getBuffer('/a.ts')).toBeUndefined();
});

describe('cache eviction', () => {
  it.each([
    ['buffer', (i: number) => store().setBuffer(`/file-${i}.ts`, `content-${i}`), () => store().buffers],
    [
      'view state',
      (i: number) => store().saveViewState(`/file-${i}.ts`, { selectionAnchor: i, selectionHead: i, scrollTop: 0 }),
      () => store().viewStates,
    ],
  ] as const)('keeps 50 %s entries and evicts the oldest on the 51st', (_name, add, cache) => {
    for (let i = 0; i < 50; i++) add(i);
    expect(cache().size).toBe(50);
    expect(cache().has('/file-0.ts')).toBe(true);
    add(50);
    expect(cache().size).toBe(50);
    expect(cache().has('/file-0.ts')).toBe(false);
    expect(cache().has('/file-50.ts')).toBe(true);
  });
});

it('consumeRevealTarget hands the target over once and forgets it', () => {
  store().setRevealTarget('/a.ts', { line: 3, character: 1 });
  store().setRevealTarget('/b.ts', { line: 9, character: 0 });
  expect(store().consumeRevealTarget('/a.ts')).toEqual({ line: 3, character: 1 });
  expect([...store().revealTargets.keys()]).toEqual(['/b.ts']);
  expect(store().consumeRevealTarget('/a.ts')).toBeUndefined();
});
