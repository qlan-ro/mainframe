/** The colour overlay behind the textarea: it repeats the text character for character, and only tints tokens. */
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useSessionReferences } from '../../sessions/session-reference-store';

const composer = vi.hoisted(() => ({ text: '' }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ composer, threadListItem: { id: 't1' } }),
}));

import { ComposerHighlight } from '../ComposerHighlight';

const ACCENT = 'text-accent-ink';
const SESSION = 'text-mf-directive-session';

afterEach(() => useSessionReferences.setState({ byThread: {} }));

it.each<[string, string, string | null, [string, string][]]>([
  ['a mention', 'see @src/app.ts now', null, [['@src/app.ts', ACCENT]]],
  [
    'every token of a command line',
    '/review @src/app.ts and @tests/foo.ts in @session[Fix foo handling (2)] please',
    'Other session',
    [
      ['/review', ACCENT],
      ['@src/app.ts', ACCENT],
      ['@tests/foo.ts', ACCENT],
      ['@session[Fix foo handling (2)]', SESSION],
    ],
  ],
  [
    'a session label the draft recorded, after a command',
    '/review @Model Identity please',
    'Model Identity',
    [
      ['/review', ACCENT],
      ['@Model Identity', SESSION],
    ],
  ],
  [
    'a bare @name no session is recorded for, as a path',
    'ask @Model Identity now',
    'Other session',
    [['@Model', ACCENT]],
  ],
  ['nothing in plain text', 'plain message', null, []],
  ['nothing in an empty field', '', null, []],
])('tints %s', (_name, text, label, tokens) => {
  composer.text = text;
  if (label) useSessionReferences.getState().record('t1', label, '/x.jsonl');
  render(<ComposerHighlight />);

  const overlay = screen.getByTestId('composer-prompt-highlight');
  // The zero-width space keeps the line a trailing newline opens.
  expect(overlay.textContent).toBe(text && `${text}​`);
  expect([...overlay.querySelectorAll('span')].map((span) => [span.textContent, span.className])).toEqual(tokens);
  expect(overlay).toHaveAttribute('aria-hidden', 'true');
  expect(overlay).toHaveClass('pointer-events-none');
});
