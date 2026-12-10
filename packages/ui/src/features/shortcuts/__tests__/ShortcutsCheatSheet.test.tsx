/** The ⌘/ cheat sheet: dispatcher → store → dialog, and a read-only list of whatever the registry holds. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

import { useShortcutAction } from '../action-store';
import { toggleCheatSheet, useCheatSheetStore } from '../cheat-sheet-store';
import type { ShortcutDescriptor, ShortcutGroup } from '../shortcut-types';
import { ShortcutsCheatSheet } from '../ShortcutsCheatSheet';
import { useShortcutDispatcher } from '../use-shortcut-dispatcher';

function App() {
  useShortcutDispatcher();
  useShortcutAction('app.cheat-sheet', toggleCheatSheet);
  return <ShortcutsCheatSheet />;
}

const pressCheatSheet = () => fireEvent.keyDown(window, { code: 'Slash', metaKey: true });
const sheet = () => screen.queryByTestId('shortcuts-cheat-sheet');

beforeEach(() => useCheatSheetStore.setState({ open: false }));

it('opens on ⌘/, and closes on a second ⌘/ or Escape', async () => {
  render(<App />);
  pressCheatSheet();
  expect(sheet()).toBeInTheDocument();
  pressCheatSheet();
  await waitFor(() => expect(sheet()).toBeNull());

  pressCheatSheet();
  expect(sheet()).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(sheet()).toBeNull());
});

it.each(['dialog-content', 'alert-dialog-content'])('does not stack over an open %s', (slot) => {
  render(
    <>
      <div data-slot={slot} />
      <App />
    </>,
  );
  pressCheatSheet();
  expect(sheet()).toBeNull();
});

it('lists the entries it is given in group order, skips empty groups, and shows dev entries only in dev', () => {
  const entry = (group: ShortcutGroup, more: Partial<ShortcutDescriptor> = {}): ShortcutDescriptor => ({
    id: `fixture.${group}`,
    chord: { code: 'KeyZ', mod: true },
    label: `${group} action`,
    group,
    ...more,
  });
  const entries = [entry('App'), entry('App', { id: 'fixture.dev', dev: true }), entry('Workspace'), entry('Sessions')];
  const groups = () =>
    screen.getAllByTestId(/^shortcuts-cheat-sheet-group-/).map((el) => el.getAttribute('aria-label'));
  useCheatSheetStore.setState({ open: true });

  const { rerender } = render(<ShortcutsCheatSheet entries={entries} dev={false} />);
  expect(groups()).toEqual(['Sessions', 'Workspace', 'App']);
  expect(screen.getByTestId('shortcuts-cheat-sheet-row-fixture.Sessions')).toHaveTextContent('Sessions action⌘Z');
  expect(screen.queryByTestId('shortcuts-cheat-sheet-row-fixture.dev')).toBeNull();

  rerender(<ShortcutsCheatSheet entries={[...entries, entry('Chat')]} dev />);
  expect(groups()).toEqual(['Sessions', 'Chat', 'Workspace', 'App']);
  expect(screen.getByTestId('shortcuts-cheat-sheet-row-fixture.dev')).toBeInTheDocument();
});
