/** `/model`, `/permissions`, `/resume` and `/config` in the real message box: when they are offered and what they open. */
import {
  FIELD_MODES,
  fieldText,
  findField,
  pressKey,
  setFieldMode,
  typeInto,
} from '../../__tests__/composer-field-driver';
import { Harness, toolbar } from '../../__tests__/composer-field-harness';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { PickerPopover } from '../../config-toolbar/model-picker/PickerPopover';
import { useUiPrefs } from '@/store/ui-prefs';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useOverlaysStore } from '@/store/overlays';

function ModelMenu() {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-model-control>Opus</PopoverTrigger>
      <PickerPopover aria-label="Model and effort">
        <button onClick={() => setOpen(false)}>Sonnet</button>
      </PickerPopover>
    </Popover>
  );
}

let unsubscribe: () => void;
beforeEach(() => {
  toolbar.menus = <ModelMenu />;
  unsubscribe = subscribeToFileIntents();
  useOverlaysStore.getState().setPaletteOpen(false);
  useUiPrefs.setState({ sidebarView: 'chats' });
});
afterEach(() => {
  unsubscribe();
  setFieldMode('textarea');
});

const rows = () => screen.queryAllByRole('option').map((row) => row.dataset.testid);
const onNew = vi.fn();
async function write(text: string) {
  render(<Harness onNew={onNew} />);
  const field = await findField();
  act(() => field.focus());
  typeInto(field, text);
  return field;
}

it.each(FIELD_MODES)('/mo and Enter opens the model menu, and the choice leads back to the %s field', async (mode) => {
  setFieldMode(mode);
  const field = await write('/mo');
  await waitFor(() => expect(rows()).toEqual(['composer-app-command-item-model']));
  pressKey(field, 'Enter');
  const choice = await screen.findByRole('button', { name: 'Sonnet' });
  expect(fieldText(field)).toBe('');
  act(() => choice.click());
  await waitFor(() => expect(field).toHaveFocus());
  expect(onNew).not.toHaveBeenCalled();
});

it.each([
  ['/res', () => useOverlaysStore.getState().paletteOpen, true],
  ['/conf', () => useUiPrefs.getState().sidebarView, 'settings'],
])('%s and Enter opens its place', async (typed, read, expected) => {
  const field = await write(typed);
  pressKey(field, 'Enter');
  await waitFor(() => expect(read()).toBe(expected));
  expect(fieldText(field)).toBe('');
});

it.each([
  ['a bare /', '/', ['composer-command-item-compact', 'composer-command-item-review']],
  ['the agent’s own command first', '/re', ['composer-command-item-review', 'composer-app-command-item-resume']],
  ['nothing inside a sentence', 'see /conf', []],
])('lists %s', async (_name, typed, expected) => {
  await write(typed);
  await waitFor(() => expect(rows()).toEqual(expected));
});

it('offers no model menu where the box has none', async () => {
  toolbar.menus = null;
  await write('/mo');
  expect(rows()).toEqual([]);
});
