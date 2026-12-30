/** `useTriggerField` + `TriggerFieldPopover` on a plain textarea: the list, the keyboard, insertion and the ARIA. */
import { useRef, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useTriggerField } from '../use-trigger-field';
import { TriggerFieldPopover } from '../TriggerFieldPopover';
import type { TriggerConfig, TriggerItem } from '../types';

const SKILLS: TriggerItem[] = [
  { id: 'query-db', type: 'skill', label: 'Query DB', description: 'runs a query' },
  { id: 'quick-fix', type: 'skill', label: 'Quick Fix' },
  { id: 'deploy', type: 'skill', label: 'Deploy' },
];
const TREE: Record<string, TriggerItem[]> = {
  '': [
    { id: 'chat-1', type: 'session', label: 'Fix the parser' },
    { id: 'x', type: 'directory', label: 'x', description: 'x/' },
  ],
  'x/': [{ id: 'x/sub', type: 'directory', label: 'sub' }],
  'x/sub/': [{ id: 'x/sub/deep.ts', type: 'file', label: 'deep.ts' }],
};

const searchOnly = (search: (query: string) => TriggerItem[]) => ({
  categories: () => [],
  categoryItems: () => [],
  search,
});
const TRIGGERS: TriggerConfig[] = [
  {
    char: '/',
    adapter: searchOnly((q) => SKILLS.filter((s) => s.id.includes(q))),
    formatter: { serialize: (i) => `/${i.id}` },
    itemTestIdPrefix: 'skill',
  },
  {
    char: '@',
    adapter: searchOnly((q) => TREE[q] ?? []),
    formatter: { serialize: (i) => (i.type === 'directory' ? `@${i.id}/` : `@${i.id}`) },
    itemTestIdPrefix: 'file',
    itemTestId: (i) => (i.type === 'session' ? `session-${i.id}` : undefined),
    itemGlyph: (i) => (i.type === 'session' ? <i># </i> : null),
    closeOnInsert: (i) => i.type !== 'directory',
  },
];

let handled: boolean | undefined;

function Field({ triggers = TRIGGERS }: { triggers?: TriggerConfig[] }) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const field = useTriggerField({ value, onChange: setValue, textareaRef, triggers });
  return (
    <TriggerFieldPopover field={field} testId="popover">
      <div>
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            field.setCursorPosition(e.target.selectionStart);
          }}
          onKeyDown={(e) => {
            handled = field.handleKeyDown(e);
          }}
          {...field.ariaProps}
        />
      </div>
    </TriggerFieldPopover>
  );
}

const input = () => screen.getByRole<HTMLTextAreaElement>('combobox');
const popover = () => screen.queryByTestId('popover');
const rows = () => screen.queryAllByRole('option').map((row) => row.dataset.testid);
const highlighted = () => screen.getAllByRole('option').find((row) => row.hasAttribute('data-highlighted'))!;

/** Types `marked` with the cursor at `|`, or at the end. */
function type(marked: string) {
  const value = marked.replace('|', '');
  const cursor = marked.includes('|') ? marked.indexOf('|') : value.length;
  fireEvent.change(input(), { target: { value, selectionStart: cursor, selectionEnd: cursor } });
}

/** Presses a key: whether the field consumed it, and whether the browser default was prevented. */
function press(key: string, init: KeyboardEventInit = {}) {
  const prevented = !fireEvent.keyDown(input(), { key, ...init });
  return { handled, prevented };
}
const CONSUMED = { handled: true, prevented: true };
const IGNORED = { handled: false, prevented: false };

it('lists the matches of the token under the cursor in a combobox popover outside the field', () => {
  const { container } = render(<Field />);
  type('plain text');
  expect(popover()).toBeNull();
  expect(input()).toHaveAttribute('aria-expanded', 'false');
  expect(input()).not.toHaveAttribute('aria-activedescendant');

  type('/');
  expect(rows()).toEqual(['skill-query-db', 'skill-quick-fix', 'skill-deploy']);
  type('/qu');
  expect(rows()).toEqual(['skill-query-db', 'skill-quick-fix']);
  // An in-flow list would grow the composer and push the transcript on every open and close.
  expect(container).not.toContainElement(popover());
  expect(input()).toHaveAttribute('aria-haspopup', 'listbox');
  expect(input()).toHaveAttribute('aria-expanded', 'true');
  expect(input()).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
  expect(input()).toHaveAttribute('aria-activedescendant', screen.getByTestId('skill-query-db').id);

  // Clicking to move the caret mid-token must not dismiss the list.
  fireEvent.pointerDown(input());
  expect(popover()).toBeInTheDocument();
});

it('lets a trigger name its rows and lead them with a glyph, item by item', () => {
  render(<Field />);
  type('@');
  expect(rows()).toEqual(['session-chat-1', 'file-x']);
  expect(screen.getByTestId('session-chat-1')).toHaveTextContent(/^# Fix the parser$/);
  expect(screen.getByTestId('file-x')).toHaveTextContent(/^xx\/$/);
});

it('gives the keys back when the token matches nothing, except Escape', () => {
  render(<Field />);
  type('/zzz');
  expect(popover()).toBeNull();
  expect(press('Enter')).toEqual(IGNORED);
  expect(press('ArrowDown')).toEqual(IGNORED);
  expect(press('Escape')).toEqual(CONSUMED);
  expect(press('Escape')).toEqual(IGNORED);
});

it('closes on Escape until the token is extended', () => {
  render(<Field />);
  type('/qu');
  expect(press('Escape')).toEqual(CONSUMED);
  expect(popover()).toBeNull();
  expect(press('Escape')).toEqual(IGNORED);
  type('/qui');
  expect(rows()).toEqual(['skill-quick-fix']);
});

it('moves one highlight with the arrows and the pointer, and Enter picks it', () => {
  render(<Field />);
  type('/');
  const [first, second, third] = screen.getAllByRole('option') as [HTMLElement, HTMLElement, HTMLElement];
  const expectHighlight = (row: HTMLElement) => {
    expect(highlighted()).toBe(row);
    expect(screen.getAllByRole('option', { selected: true })).toEqual([row]);
    expect(input()).toHaveAttribute('aria-activedescendant', row.id);
  };
  expectHighlight(first);
  expect(press('ArrowDown')).toEqual(CONSUMED);
  expectHighlight(second);
  expect(press('ArrowUp')).toEqual(CONSUMED);
  expectHighlight(first);
  press('ArrowUp');
  expectHighlight(third);
  press('ArrowDown');
  expectHighlight(first);
  // What WebKit sends when the list scrolls under a resting pointer.
  fireEvent.mouseMove(second);
  expectHighlight(first);
  fireEvent.mouseMove(second, { movementY: 1 });
  expectHighlight(second);

  expect(press('Enter', { shiftKey: true })).toEqual(IGNORED);
  expect(input().value).toBe('/');
  expect(press('Enter')).toEqual(CONSUMED);
  expect(input().value).toBe('/quick-fix ');
});

const listing = (...items: TriggerItem[]): TriggerConfig[] => [{ ...TRIGGERS[0]!, adapter: searchOnly(() => items) }];
const [QUERY_DB, QUICK_FIX, DEPLOY] = SKILLS as [TriggerItem, TriggerItem, TriggerItem];

it.each<[string, string[], TriggerItem[], string]>([
  ['stays on the row an arrow chose', ['ArrowDown'], [DEPLOY, QUERY_DB, { ...QUICK_FIX }], '/quick-fix '],
  ['stays on the first row nobody moved from', [], [DEPLOY, QUERY_DB, QUICK_FIX], '/query-db '],
  ['goes to the first row when its own is gone', ['ArrowDown'], [DEPLOY, QUERY_DB], '/deploy '],
  [
    'does not follow the id of another kind of row',
    ['ArrowDown'],
    [DEPLOY, { ...QUICK_FIX, type: 'agent' }],
    '/deploy ',
  ],
])('when the list changes under the same text, the highlight %s', (_what, keys, next, picked) => {
  const view = render(<Field triggers={listing(QUERY_DB, QUICK_FIX)} />);
  type('/');
  for (const key of keys) press(key);
  view.rerender(<Field triggers={listing(...next)} />);
  expect(input()).toHaveAttribute('aria-activedescendant', highlighted().id);
  press('Enter');
  expect(input()).toHaveValue(picked);
});

it('walks through rows that hold the same item, one at a time', () => {
  const complained = vi.spyOn(console, 'error');
  const agent = (id: string, label = id): TriggerItem => ({ id, type: 'agent', label });
  const twice = [agent('reviewer', 'reviewer, project'), agent('reviewer', 'reviewer, home')];
  render(<Field triggers={listing(agent('planner'), ...twice, agent('writer'))} />);
  type('/');
  const all = screen.getAllByRole('option');
  for (const row of [...all, all[0]!]) {
    expect(screen.getAllByRole('option', { selected: true })).toEqual([row]);
    expect(all.filter((other) => other.hasAttribute('data-highlighted'))).toEqual([row]);
    expect(document.getElementById(input().getAttribute('aria-activedescendant')!)).toBe(row);
    press('ArrowDown');
  }
  expect(complained).not.toHaveBeenCalled();
});

it('starts at the first row again for another text', () => {
  render(<Field triggers={listing(QUERY_DB, QUICK_FIX, DEPLOY)} />);
  type('/');
  press('ArrowDown');
  type('/q');
  press('Enter');
  expect(input()).toHaveValue('/query-db ');
});

afterEach(() => vi.restoreAllMocks());

it('scrolls to the row an arrow highlights, and never for the pointer', () => {
  // jsdom has no layout, so the request to scroll is the only thing to see.
  const scrolled: (string | undefined)[] = [];
  Element.prototype.scrollIntoView ??= () => {};
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) {
    scrolled.push(this.dataset.testid);
  });
  render(<Field />);
  type('/');
  // cmdk asks for the first row as the list opens.
  scrolled.length = 0;
  fireEvent.mouseMove(screen.getByTestId('skill-deploy'), { movementY: 1 });
  expect(scrolled).toEqual([]);
  press('ArrowUp');
  press('ArrowUp');
  expect(scrolled).toEqual(['skill-quick-fix', 'skill-query-db']);
});

it.each([
  ['at the end', 'hey /qu', 'hey /quick-fix |'],
  ['before a space, which it reuses', '/qu| rest', '/quick-fix |rest'],
  ['before other text, which it separates', '/qu|,rest', '/quick-fix |,rest'],
])('replaces only the token on a click %s, leaves one space and closes', (_case, typed, expected) => {
  render(<Field />);
  type(typed);
  fireEvent.click(screen.getByTestId('skill-quick-fix'));
  const { value, selectionStart } = input();
  expect(`${value.slice(0, selectionStart)}|${value.slice(selectionStart)}`).toBe(expected);
  expect(popover()).toBeNull();
});

it('keeps the token open through directory picks and closes on the file', () => {
  render(<Field />);
  type('@x/| rest');
  fireEvent.click(screen.getByTestId('file-x/sub'));
  expect(input()).toHaveValue('@x/sub/ rest');
  expect(input().selectionStart).toBe('@x/sub/'.length);
  fireEvent.click(screen.getByTestId('file-x/sub/deep.ts'));
  expect(input()).toHaveValue('@x/sub/deep.ts rest');
  expect(popover()).toBeNull();
});
