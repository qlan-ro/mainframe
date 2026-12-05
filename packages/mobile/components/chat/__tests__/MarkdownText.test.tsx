import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import type { MvSelectableTextProps } from '../../../modules/mv-selectable-text';
import { runsToCopyText } from '../../../lib/markdown-blocks';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Copy: Icon };
});
const setStringAsync = vi.fn().mockResolvedValue(undefined);
vi.mock('expo-clipboard', () => ({ setStringAsync: (...args: unknown[]) => setStringAsync(...args) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
// Every selectable block renders through this native view; it pulls in `expo`
// (`requireNativeView`), which isn't available in the jsdom test environment. The stand-in
// records the props each block was given, which is what the JS mapping is responsible for.
const mounted = vi.hoisted(() => ({ props: [] as MvSelectableTextProps[] }));
vi.mock('../../../modules/mv-selectable-text', () => ({
  MvSelectableText: (props: MvSelectableTextProps) => {
    mounted.props.push(props);
    return React.createElement('div', { 'data-testid': props.testID });
  },
}));

import { Linking } from 'react-native';
import { MarkdownText } from '../MarkdownText';

/** Props of the views currently mounted with `testID`, in document order. */
function viewsWith(testID: string): MvSelectableTextProps[] {
  const count = screen.queryAllByTestId(testID).length;
  const all = mounted.props.filter((p) => p.testID === testID);
  return all.slice(all.length - count);
}

function nativeViewCount(): number {
  return [
    'markdown-paragraph',
    'markdown-list',
    'markdown-quote',
    'markdown-code',
    'markdown-table-header',
    'markdown-table-row',
  ]
    .map((id) => screen.queryAllByTestId(id).length)
    .reduce((a, b) => a + b, 0);
}

beforeEach(() => {
  mounted.props = [];
  setStringAsync.mockClear();
  // Reassigning (rather than re-`vi.spyOn`-ing) gives a fresh mock with empty call
  // history each test — `vi.spyOn` on an already-spied method reuses the same spy.
  Linking.openURL = vi.fn().mockResolvedValue(undefined);
});

describe('MarkdownText list blocks', () => {
  it('renders a whole list as one native view, not one per item', () => {
    render(<MarkdownText text={'Intro\n\n- one\n- two\n- three\n\nOutro'} />);

    expect(screen.getAllByTestId('markdown-paragraph')).toHaveLength(2);
    expect(screen.getAllByTestId('markdown-list')).toHaveLength(1);
    expect(nativeViewCount()).toBe(3);
  });

  it('keeps nested lists in the same view and out of the copied text', () => {
    render(<MarkdownText text={'1. one\n   - a\n   - b\n2. two'} />);

    const [list] = viewsWith('markdown-list');
    expect(screen.getAllByTestId('markdown-list')).toHaveLength(1);
    expect(runsToCopyText(list!.runs)).toBe('one\na\nb\ntwo');
    expect(list!.runs.filter((r) => r.marker).map((r) => r.text)).toEqual(['1.\t', '•\t', '•\t', '2.\t']);
  });

  it('opens a web link inside a list through the native view', () => {
    render(<MarkdownText text="- [docs](https://example.com/docs)" />);

    const [list] = viewsWith('markdown-list');
    expect(list!.runs).toContainEqual(expect.objectContaining({ text: 'docs', link: 'https://example.com/docs' }));
    list!.onLinkPress!('https://example.com/docs');

    expect(Linking.openURL).toHaveBeenCalledTimes(1);
    expect(Linking.openURL).toHaveBeenCalledWith('https://example.com/docs');
  });

  it('copies a non-openable link instead of opening it', () => {
    render(<MarkdownText text="- [files](ftp://files.example.com/notes.txt)" />);

    viewsWith('markdown-list')[0]!.onLinkPress!('ftp://files.example.com/notes.txt');

    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(setStringAsync).toHaveBeenCalledWith('ftp://files.example.com/notes.txt');
  });

  it('wires the marker color and the theme to the view', () => {
    render(<MarkdownText text="- a" />);

    const [list] = viewsWith('markdown-list');
    expect(list!.markerColor).toBeTruthy();
    expect(list!.markerColor).not.toBe(list!.color);
    expect(list!.onQuote).toBeTypeOf('function');
  });
});

describe('MarkdownText quote blocks', () => {
  it('renders a quote as one native view inside the quote bar', () => {
    render(<MarkdownText text={'> first\n>\n> second [x](https://example.com)'} />);

    const [quote] = viewsWith('markdown-quote');
    expect(screen.getAllByTestId('markdown-quote')).toHaveLength(1);
    expect(nativeViewCount()).toBe(1);
    expect(runsToCopyText(quote!.runs)).toBe('first\nsecond x');
    expect(quote!.runs).toContainEqual(expect.objectContaining({ text: 'x', link: 'https://example.com' }));
  });
});

describe('MarkdownText fallbacks', () => {
  it('keeps each list paragraph selectable when an item holds a code block', () => {
    render(<MarkdownText text={'- install:\n\n  ```bash\n  npm i\n  ```\n- done'} />);

    expect(screen.queryAllByTestId('markdown-list')).toHaveLength(0);
    const texts = viewsWith('markdown-paragraph').map((p) => runsToCopyText(p.runs));
    expect(texts).toEqual(['install:', 'done']);
    expect(runsToCopyText(viewsWith('markdown-code')[0]!.runs)).toBe('npm i');
  });

  it('keeps each quote paragraph selectable when the quote holds a heading', () => {
    render(<MarkdownText text={'> ### Note\n> body text'} />);

    expect(screen.queryAllByTestId('markdown-quote')).toHaveLength(0);
    expect(viewsWith('markdown-paragraph').map((p) => runsToCopyText(p.runs))).toEqual(['Note', 'body text']);
  });

  it('flattens a list nested in a quote that falls back', () => {
    render(<MarkdownText text={'> ### Note\n>\n> - a\n> - b'} />);

    expect(screen.getAllByTestId('markdown-list')).toHaveLength(1);
    expect(screen.queryAllByTestId('markdown-quote')).toHaveLength(0);
  });
});

describe('MarkdownText code blocks', () => {
  it('renders the code body as one unwrapped monospace native view', () => {
    render(<MarkdownText text={'```ts\nconst a = 1;\nconst b = 2;\n```'} />);

    const [code] = viewsWith('markdown-code');
    expect(code!.runs).toEqual([{ text: 'const a = 1;\nconst b = 2;' }]);
    expect(code!.wrap).toBe(false);
    expect(code!.fontFamily).toBeTruthy();
    expect(code!.fontSize).toBe(12);
    expect(code!.lineHeight).toBe(19);
  });

  it('keeps the copy button and copies the whole block', () => {
    render(<MarkdownText text={'```ts\nconst answer = 42;\n```'} />);

    fireEvent.click(screen.getByTestId('markdown-copy-code'));

    expect(setStringAsync).toHaveBeenCalledWith('const answer = 42;\n');
  });

  it('makes a block without a language selectable too, with no copy button', () => {
    render(<MarkdownText text={'```\nplain\n```'} />);

    expect(screen.getAllByTestId('markdown-code')).toHaveLength(1);
    expect(screen.queryByTestId('markdown-copy-code')).toBeNull();
  });

  it('renders an indented code block the same way', () => {
    render(<MarkdownText text={'para\n\n    indented()\n'} />);

    expect(viewsWith('markdown-code')[0]!.runs).toEqual([{ text: 'indented()' }]);
  });
});

describe('MarkdownText tables', () => {
  const table = '| Name | Note |\n|---|---|\n| alpha | [docs](https://example.com) |\n| beta | two |';

  it('renders one native view per row, not per cell', () => {
    render(<MarkdownText text={table} />);

    expect(screen.getAllByTestId('markdown-table-header')).toHaveLength(1);
    expect(screen.getAllByTestId('markdown-table-row')).toHaveLength(2);
    expect(nativeViewCount()).toBe(3);
  });

  it('aligns cells with shared tab stops on an unwrapped monospace row', () => {
    render(<MarkdownText text={table} />);

    const header = viewsWith('markdown-table-header')[0]!;
    const rows = viewsWith('markdown-table-row');
    expect(header.tabStops).toEqual(rows[0]!.tabStops);
    expect(header.tabStops).toHaveLength(1);
    expect(rows.every((r) => r.wrap === false && r.fontFamily)).toBe(true);
    expect(runsToCopyText(rows[0]!.runs)).toBe('alpha\tdocs');
  });

  it('keeps a link in a cell tappable', () => {
    render(<MarkdownText text={table} />);

    const [row] = viewsWith('markdown-table-row');
    expect(row!.runs).toContainEqual(expect.objectContaining({ text: 'docs', link: 'https://example.com' }));
    row!.onLinkPress!('https://example.com');

    expect(Linking.openURL).toHaveBeenCalledWith('https://example.com');
  });
});

describe('MarkdownText paragraphs and headings', () => {
  it('still renders top-level paragraphs and headings natively with Quote wired', () => {
    render(<MarkdownText text={'# Title\n\nBody'} />);

    const views = viewsWith('markdown-paragraph');
    expect(views.map((v) => runsToCopyText(v.runs))).toEqual(['Title', 'Body']);
    expect(views.every((v) => typeof v.onQuote === 'function')).toBe(true);
  });
});
describe('MarkdownText re-renders', () => {
  const text = '- one\n- two\n\n> quote\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |';

  it('does not touch any native block when a parent re-renders with the same text', () => {
    const { rerender } = render(<MarkdownText text={text} />);
    const mountedCount = mounted.props.length;
    expect(mountedCount).toBeGreaterThan(0);

    rerender(<MarkdownText text={text} />);
    rerender(<MarkdownText text={text} />);

    expect(mounted.props).toHaveLength(mountedCount);
  });

  it('hands an unchanged block equal runs when only a later block changes', () => {
    const { rerender } = render(<MarkdownText text={'- one\n- two\n\nTail'} />);
    const before = viewsWith('markdown-list')[0]!.runs;

    rerender(<MarkdownText text={'- one\n- two\n\nTail grows'} />);
    const after = viewsWith('markdown-list')[0]!.runs;

    expect(after).toEqual(before);
  });
});
