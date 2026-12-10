/**
 * ComposerAddMenu — the composer's `+` (C4): attach files, or mention a file or
 * agent. The aui file dialog is stubbed to a spy on its trigger's click.
 */
import { cloneElement, useRef, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';

let draft = '';
const openFileDialog = vi.fn();

vi.mock('@assistant-ui/react', () => ({
  ComposerPrimitive: {
    // asChild: the real primitive clones its child with the dialog-opening click.
    AddAttachment: ({ children }: { children: ReactElement<{ onClick?: () => void }> }) =>
      cloneElement(children, { onClick: openFileDialog }),
  },
  useAui: () => ({ composer: { __internal_getRuntime: () => ({ getState: () => ({ text: draft }) }) } }),
}));

import { ComposerAddMenu } from '../ComposerAddMenu';

function Host() {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  return (
    <TooltipProvider>
      <textarea ref={textareaRef} defaultValue={draft} data-testid="host-textarea" />
      <ComposerAddMenu textareaRef={textareaRef} />
    </TooltipProvider>
  );
}

async function openMenu(text: string) {
  draft = text;
  render(<Host />);
  fireEvent.pointerDown(screen.getByTestId('composer-add-menu'), { button: 0 });
  await screen.findByTestId('composer-add-attachment');
}

beforeEach(() => openFileDialog.mockClear());

it('is a labelled button that never submits the form, and opens the file dialog once its menu closes', async () => {
  await openMenu('');
  const trigger = screen.getByTestId('composer-add-menu');
  expect(trigger).toHaveAttribute('type', 'button');
  expect(trigger).toHaveAttribute('aria-label', 'Attach or mention');
  expect(screen.getByTestId('composer-add-mention')).toHaveTextContent('Mention a file or agent…');
  const attach = screen.getByTestId('composer-add-attachment');
  expect(attach).toHaveTextContent('Attach files…');

  fireEvent.click(attach);

  await waitFor(() => expect(openFileDialog).toHaveBeenCalledTimes(1));
});

it.each([
  ['an empty draft gets a bare @', '', '@'],
  ['a draft with no trailing whitespace gets a leading space', 'hello', 'hello @'],
  ['a draft already ending in a space gets none added', 'hello ', 'hello @'],
  ['a draft ending in a newline gets none added', 'hello\n', 'hello\n@'],
])('mention: %s', async (_label, initial, expected) => {
  await openMenu(initial);

  fireEvent.click(screen.getByTestId('composer-add-mention'));

  await waitFor(() => expect(screen.getByTestId('host-textarea')).toHaveValue(expected));
});
