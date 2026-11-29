import { useRef, useState } from 'react';
import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useAppShortcutActions } from '@/app/use-app-shortcut-actions';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useOverlaysStore } from '@/store/overlays';
import { ComposerField } from '../composer-field';
import { createLexicalComposerBridge } from '../lexical/lexical-bridge';
import { FIELD_MODES, findField, pressKey, RuntimeShell, type FieldMode } from './composer-field-driver';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

function ShortcutHarness({ mode }: { mode: FieldMode }) {
  useShortcutDispatcher();
  useAppShortcutActions({ onNewSession: () => {} });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [bridge] = useState(() => (mode === 'chips' ? createLexicalComposerBridge() : null));

  return (
    <RuntimeShell>
      <ComposerField
        bridge={bridge}
        textareaRef={textareaRef}
        placeholder="Message"
        onKeyDown={() => {}}
        onEnter={() => {}}
        onShiftTab={() => {}}
      />
    </RuntimeShell>
  );
}

it.each(FIELD_MODES)('opens the command palette with Cmd+K from the focused %s composer', async (mode) => {
  const unsubscribe = subscribeToFileIntents();
  useOverlaysStore.getState().setPaletteOpen(false);
  try {
    render(<ShortcutHarness mode={mode} />);
    const field = await findField();
    act(() => field.focus());
    expect(field).toHaveFocus();
    pressKey(field, 'k', { code: 'KeyK', metaKey: true });
    expect(useOverlaysStore.getState().paletteOpen).toBe(true);
  } finally {
    unsubscribe();
    useOverlaysStore.getState().setPaletteOpen(false);
  }
});
