import { describe, expect, it } from 'vitest';
import { layoutPersistOptions, reviveSessions } from '../layout-persist';
import { useLayoutStore } from '../layout';
import type { RunState } from '../run-pane';
import type { SessionWorkspace } from '../layout';

const layout: SessionWorkspace['layout'] = {
  top: ['chat', 'workspace'],
  topFlex: { chat: 0.6, workspace: 0.4 },
};

const run = (tabs: Array<{ id: string; kind: string; title: string; path?: string }>): RunState =>
  ({ dir: 'v', flex: [1, 1], panes: [{ id: 'p1', active: tabs[0]?.id ?? null, tabs }] }) as RunState;

const placement = (layout: unknown) => reviveSessions({ 'chat-1': { layout, run: null } }).get('chat-1')!.layout;

it.each([
  [
    'a v1 workspace takes the run weight over the files one',
    { top: ['chat', 'run'], topFlex: { chat: 0.6, files: 0.3, run: 0.4 } },
    { top: ['chat', 'workspace'], topFlex: { chat: 0.6, workspace: 0.4 } },
  ],
  ['a hidden chat stays hidden', { top: ['workspace'], topFlex: {} }, { top: ['workspace'], topFlex: {} }],
  [
    'chat returns to the left of a workspace dragged to its other side',
    { top: ['workspace', 'chat'], topFlex: {} },
    { top: ['chat', 'workspace'], topFlex: {} },
  ],
  [
    'a dragged width that is not a number is dropped',
    { top: ['chat', 'workspace'], topFlex: { workspace: 'wide' } },
    { top: ['chat', 'workspace'], topFlex: {} },
  ],
])('a stored placement: %s', (_name, stored, expected) => {
  expect(placement(stored)).toEqual(expected);
});

it.each([
  ['a string', 'nope'],
  ['a list', [{ layout: { top: ['chat'], topFlex: {} }, run: null }]],
])('reads sessions stored as %s as none', (_name, stored) => {
  expect(reviveSessions(stored).size).toBe(0);
});

it('makes no session out of stored chat tabs with nothing readable in them', () => {
  expect(reviveSessions(undefined, { ghost: { panes: [{ id: 'p', tabs: [] }] } }).has('ghost')).toBe(false);
});

describe('a v1 layout', () => {
  const read = (persisted: unknown) =>
    (
      layoutPersistOptions.merge!(layoutPersistOptions.migrate!(persisted, 1), useLayoutStore.getState()) as {
        sessions: Map<string, SessionWorkspace>;
      }
    ).sessions;
  const migrated = (l: unknown) => read({ sessions: { 'chat-1': { layout: l, run: null } } }).get('chat-1')!.layout;

  it.each([
    ['renames a `run` surface', ['chat', 'run'], ['chat', 'workspace']],
    ['renames a `files` surface', ['chat', 'files'], ['chat', 'workspace']],
    ['dedupes files+run into one workspace', ['files', 'run'], ['workspace']],
  ])('%s', (_name, top, expected) => {
    expect(migrated({ top, bottom: null, topFlex: {}, vFlex: { top: 1, bottom: 0.4 } }).top).toEqual(expected);
  });

  it('leaves persisted tabs alone — they already carry the merged RunTab shape', () => {
    const persisted = {
      sessions: {
        'chat-1': {
          layout: { top: ['run'], bottom: null, topFlex: {}, vFlex: { top: 1, bottom: 0.4 } },
          run: run([{ id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' }]),
        },
      },
    };
    expect(
      read(persisted)
        .get('chat-1')!
        .run!.panes[0]!.tabs.map((t) => t.id),
    ).toEqual(['c1']);
  });

  it('survives an empty / absent persisted payload', () => {
    expect(read(undefined).size).toBe(0);
  });
});

describe('what is read', () => {
  const read = (sessions: unknown) =>
    (
      layoutPersistOptions.merge!({ sessions }, useLayoutStore.getState()) as {
        sessions: Map<string, SessionWorkspace>;
      }
    ).sessions;
  const good = { layout, run: run([{ id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' }]) };

  it('drops a tab of a kind this build does not know', () => {
    const out = read({
      'chat-1': {
        layout,
        run: run([
          { id: 'x', kind: 'hologram', title: 'From the future' },
          { id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' },
        ]),
      },
    });
    expect(out.get('chat-1')!.run!.panes[0]).toMatchObject({ active: 'c1', tabs: [{ id: 'c1' }] });
  });

  it.each([
    ['null', null],
    ['a string', 'nope'],
    ['no layout', { run: null }],
    ['a layout with no surfaces', { layout: {}, run: null }],
    ['surfaces that are not a list', { layout: { top: 'chat' }, run: null }],
    ['flex that is not an object', { layout: { top: ['chat'], topFlex: 3 }, run: null }],
    ['panes that are not a list', { layout, run: { dir: 'v', flex: [1], panes: 'none' } }],
    ['a pane with no tabs', { layout, run: { dir: 'v', flex: [1], panes: [{ id: 'p' }] } }],
    [
      'a tab that is nothing',
      { layout, run: { dir: 'v', flex: [1], panes: [{ id: 'p', tabs: [null], active: null }] } },
    ],
  ])('keeps the other sessions when one entry is %s', (_, bad) => {
    const out = read({ bad, 'chat-1': good });
    expect(out.get('chat-1')).toEqual({ layout, run: { ...good.run, flex: [1] } });
    const salvaged = out.get('bad');
    if (salvaged) expect(salvaged.layout.top.length).toBeGreaterThan(0);
  });
});
