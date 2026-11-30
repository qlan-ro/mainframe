import { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEditor, type LexicalEditor } from 'lexical';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ComposerField } from '@/features/chat/composer/composer-field';
import { FIELD_MODES, RuntimeShell, type FieldMode } from '@/features/chat/composer/__tests__/composer-field-driver';
import { createLexicalComposerBridge } from '@/features/chat/composer/lexical/lexical-bridge';
import { beginBootRestore, decideBootRestore, resetBootRestore } from '@/features/sessions/runtime/boot-restore';
import type { RunTab } from '@/store/run-pane';
import { ConversationTabBody } from '../ConversationTabBody';

const mode = vi.hoisted(() => ({ current: 'textarea' as FieldMode }));
vi.mock('../SideChatTabBody', () => ({ SideChatTabBody: () => <Field /> }));
vi.mock('../ChatTabBody', () => ({ ChatTabBody: () => <Field /> }));
vi.mock('../SubagentTabBody', () => ({ SubagentTabBody: () => null }));

function Field() {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [bridge] = useState(() => (mode.current === 'chips' ? createLexicalComposerBridge() : null));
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

const tab = { id: 'restored', kind: 'chat', role: 'side', title: 'Side chat', chatId: 'side' } satisfies RunTab;

function Window() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <div data-testid="main">
        <Field />
      </div>
      <button onClick={() => setOpen(!open)}>{open ? 'Close side chat' : 'Open side chat'}</button>
      {open && <ConversationTabBody tab={tab} active />}
    </>
  );
}

beforeEach(() => {
  // jsdom does not move DOM focus when Lexical sets the selection.
  vi.spyOn(Object.getPrototypeOf(createEditor()) as LexicalEditor, 'focus').mockImplementation(function (
    this: LexicalEditor,
  ) {
    this.getRootElement()?.focus();
  });
});

afterEach(() => {
  cleanup();
  resetBootRestore();
  vi.restoreAllMocks();
});

it.each(FIELD_MODES)('keeps the main %s composer focused while restoring a side chat', async (fieldMode) => {
  mode.current = fieldMode;
  beginBootRestore();
  render(<Window />);
  const input = 'chat-composer-input';
  await within(screen.getByTestId('workspace-conversation-restored')).findByTestId(input);
  const main = await within(screen.getByTestId('main')).findByTestId(input);
  await waitFor(() => expect(main).toHaveFocus());
  act(() => decideBootRestore(null));
  expect(main).toHaveFocus();
});

it.each(FIELD_MODES)('focuses the side %s composer when opened after boot', async (fieldMode) => {
  mode.current = fieldMode;
  beginBootRestore();
  render(<Window />);
  const input = 'chat-composer-input';
  await within(screen.getByTestId('workspace-conversation-restored')).findByTestId(input);
  const main = await within(screen.getByTestId('main')).findByTestId(input);
  await waitFor(() => expect(main).toHaveFocus());
  act(() => decideBootRestore(null));
  fireEvent.click(screen.getByRole('button', { name: 'Close side chat' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open side chat' }));
  const side = await within(screen.getByTestId('workspace-conversation-restored')).findByTestId(input);
  await waitFor(() => expect(side).toHaveFocus());
});
