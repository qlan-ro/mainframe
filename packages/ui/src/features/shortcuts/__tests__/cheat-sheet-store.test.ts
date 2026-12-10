// @vitest-environment jsdom
/**
 * The cheat sheet's open state. `toggleCheatSheet` implements a three-way
 * rule: open → close; closed with another modal already in the document
 * (facts 8/9) → stay closed; closed with nothing else open → open. The
 * dialog reads this store, never the other way round (Task 11 note).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useCheatSheetStore, toggleCheatSheet } from '../cheat-sheet-store';

function mountModal(slot: string): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-slot', slot);
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  useCheatSheetStore.setState({ open: false });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('toggleCheatSheet', () => {
  it('stays closed when an alert dialog is already open in the document', () => {
    mountModal('alert-dialog-content');

    toggleCheatSheet();

    expect(useCheatSheetStore.getState().open).toBe(false);
  });
});
