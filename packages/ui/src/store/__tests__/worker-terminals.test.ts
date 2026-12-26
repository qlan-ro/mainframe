import { beforeEach, expect, it } from 'vitest';
import { useLayoutStore } from '../layout';
import { closeTerminalsOf, hasTerminalsOf, parkDraftTerminals, takeBackTerminals } from '../worker-terminals';

const layout = () => useLayoutStore.getState();
const terminal = (id: string, scopeKey?: string, daemonId = 'local') => ({
  id,
  kind: 'terminal' as const,
  title: 'Terminal',
  daemonId,
  scopeKey,
});
const shown = () => (layout().run?.panes ?? []).flatMap((pane) => pane.tabs.map((tab) => tab.id));

beforeEach(() => {
  closeTerminalsOf(() => true);
  useLayoutStore.setState({ ...useLayoutStore.getInitialState(), sessions: new Map() });
});

it('gives back the terminals of every unsent session left in that place, once, and only those', () => {
  layout().setActiveSession('__LOCALID_1');
  layout().addRunTab(terminal('first', 'shop:/shop'));
  parkDraftTerminals();
  layout().setActiveSession('__LOCALID_2');
  for (const tab of [
    terminal('second', 'shop:/shop'),
    terminal('worktree', 'shop:/shop/wt'),
    terminal('home'),
    terminal('studio', 'shop:/shop', 'studio'),
  ])
    layout().addRunTab(tab);
  parkDraftTerminals();
  expect(shown()).toEqual([]);

  layout().setActiveSession('__LOCALID_3');
  takeBackTerminals('shop:/shop');
  takeBackTerminals('shop:/shop');
  expect(shown()).toEqual(['first', 'second']);
  expect(layout().layout.top).toContain('workspace');
  layout().setActiveSession('__LOCALID_4');
  takeBackTerminals(null);
  expect(shown()).toEqual(['home']);
});

it('leaves the terminals of a sent session where they are', () => {
  layout().setActiveSession('chat');
  layout().addRunTab(terminal('t', 'shop:/shop'));
  parkDraftTerminals();
  expect(shown()).toEqual(['t']);
});

it('counts and closes those that wait', () => {
  layout().setActiveSession('__LOCALID_1');
  layout().addRunTab(terminal('t', undefined, 'studio'));
  parkDraftTerminals();
  const studio = (id: string) => id === 'studio';
  expect(hasTerminalsOf(studio)).toBe(true);
  closeTerminalsOf(studio);
  expect(hasTerminalsOf(studio)).toBe(false);
});
