import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { editorBufferKey, htmlBufferKey, unsavedFilesOpenedFrom, unsavedFilesUnder, useEditorStore } from '../editor';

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

describe('unsaved files of a folder', () => {
  const edit = (key: string, dirty = true) => store().setBuffer(key, 'typed', dirty);
  const html = (path: string, base: string) => htmlBufferKey(JSON.stringify(['project', path]), 'p1', base);

  it('lists the edits opened from it, not those of its neighbours', () => {
    edit(editorBufferKey('src/a.ts', { projectId: 'p1', projectPath: '/repo' }));
    edit(html('/repo/site/index.html', '/repo'));
    edit(editorBufferKey('saved.ts', { projectId: 'p1', projectPath: '/repo' }), false);
    edit(editorBufferKey('b.ts', { projectId: 'p1', projectPath: '/repo-two' }));
    edit(editorBufferKey('c.ts', { projectPath: '/repo', worktreePath: '/repo/.worktrees/c' }));
    expect(unsavedFilesOpenedFrom('/repo')).toEqual(['src/a.ts', 'site/index.html']);
  });

  it('lists the edits a delete takes, also those opened from the folder above', () => {
    edit(editorBufferKey('a.ts', { projectPath: '/repo', worktreePath: '/repo/.worktrees/c' }));
    edit(editorBufferKey('.worktrees/c/b.ts', { projectPath: '/repo' }));
    edit(html('/repo/.worktrees/c/index.html', '/repo'));
    edit(editorBufferKey('.worktrees/c-two/d.ts', { projectPath: '/repo' }));
    edit(editorBufferKey('e.ts', { projectPath: '/repo' }));
    expect(unsavedFilesUnder('/repo/.worktrees/c')).toEqual(['a.ts', 'b.ts', 'index.html']);
  });

  it('passes over a key it can’t read', () => {
    edit(editorBufferKey('a.ts', { projectPath: '/repo' }));
    for (const key of ['{"no]', '[]', '[null,"/repo",null]', '[null,{},"b.ts"]', '[null,"/repo","[\\"c.ts"]'])
      edit(daemonScopedKey(key));
    edit(daemonScopedKey('not json]'));
    expect(unsavedFilesUnder('/repo')).toEqual(['a.ts']);
  });

  it('keeps the computers apart', () => {
    const here = getActiveDaemon();
    onTestFinished(() => setActiveDaemon(here));
    setActiveDaemon({ ...here, id: 'studio' });
    edit(editorBufferKey('a.ts', { worktreePath: '/wt/c' }));
    setActiveDaemon(here);
    expect(unsavedFilesOpenedFrom('/wt/c')).toEqual([]);
    expect(unsavedFilesUnder('/wt/c')).toEqual([]);
    expect(unsavedFilesUnder('/wt/c', 'studio')).toEqual(['a.ts']);
  });
});

it('consumeRevealTarget hands the target over once and forgets it', () => {
  store().setRevealTarget('/a.ts', { line: 3, character: 1 });
  store().setRevealTarget('/b.ts', { line: 9, character: 0 });
  expect(store().consumeRevealTarget('/a.ts')).toEqual({ line: 3, character: 1 });
  expect([...store().revealTargets.keys()]).toEqual(['/b.ts']);
  expect(store().consumeRevealTarget('/a.ts')).toBeUndefined();
});
