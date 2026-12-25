import { beforeEach, expect, it } from 'vitest';
import { useLayoutStore } from '../layout';
import { parkDraftTerminals, takeBackDraftTerminals } from '../worker-terminals';

const layout = () => useLayoutStore.getState();
const terminal = (id: string) => ({ id, kind: 'terminal' as const, title: 'Terminal', daemonId: 'local' });

beforeEach(() => useLayoutStore.setState({ ...useLayoutStore.getInitialState(), sessions: new Map() }));

it.each([
  ['one after the other', true],
  ['in one switch', false],
])('gives the next unsent session the terminals of all that were left on its worker %s', (_when, twice) => {
  layout().setActiveSession('__LOCALID_1');
  layout().addRunTab(terminal('first'));
  if (twice) parkDraftTerminals();
  layout().setActiveSession('__LOCALID_2');
  layout().addRunTab(terminal('second'));
  parkDraftTerminals();

  takeBackDraftTerminals('__LOCALID_3');
  layout().setActiveSession('__LOCALID_3');
  expect(layout().run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.id))).toEqual(['first', 'second']);
  expect(layout().layout.top).toContain('workspace');
  expect([...layout().sessions.keys()]).toEqual(['__LOCALID_3']);
});
