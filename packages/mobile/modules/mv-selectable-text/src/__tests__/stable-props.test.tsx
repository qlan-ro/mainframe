import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';

// The native view stand-in records the props React hands it. A prop whose reference changes
// is re-sent to the native side, and a re-applied prop is what used to drop a text selection.
const native = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => ({}),
  requireNativeView: () => (props: Record<string, unknown>) => {
    native.props.push(props);
    return null;
  },
}));
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  processColor: (c: string) => c,
}));

import { MvSelectableText, runsEqual, type SelectableRun } from '../MvSelectableText';

const base = { color: '#111111', linkColor: '#0a84ff' };
const list = (): SelectableRun[] => [
  { text: '•\t', marker: true, indent: 24 },
  { text: 'item', indent: 24 },
  { text: 'link', link: 'https://example.com', indent: 24 },
];

beforeEach(() => {
  native.props = [];
});

describe('runsEqual', () => {
  it('is true for equal content in a different array', () => {
    expect(runsEqual(list(), list())).toBe(true);
  });

  it('is false when any field of any run differs', () => {
    const changed = list();
    changed[1] = { ...changed[1]!, bold: true };
    expect(runsEqual(list(), changed)).toBe(false);
    expect(runsEqual(list(), list().slice(1))).toBe(false);
    expect(runsEqual([{ text: 'a', indent: 24 }], [{ text: 'a', indent: 48 }])).toBe(false);
  });
});

describe('MvSelectableText native props across re-renders', () => {
  it('re-renders with equal runs and tab stops without changing a single native prop reference', () => {
    const { rerender } = render(<MvSelectableText runs={list()} tabStops={[40, 80]} {...base} />);
    const first = native.props.at(-1)!;

    rerender(<MvSelectableText runs={list()} tabStops={[40, 80]} {...base} />);
    const second = native.props.at(-1)!;

    expect(native.props.length).toBeGreaterThan(1);
    expect(second.runs).toBe(first.runs);
    expect(second.tabStops).toBe(first.tabStops);
    for (const key of [
      'color',
      'linkColor',
      'codeColor',
      'markerColor',
      'fontSize',
      'lineHeight',
      'wrap',
      'letterSpacing',
      'fontFamily',
    ]) {
      expect(second[key]).toEqual(first[key]);
    }
  });

  it('keeps the empty tab-stop list stable when none are given', () => {
    const { rerender } = render(<MvSelectableText runs={list()} {...base} />);
    const first = native.props.at(-1)!;

    rerender(<MvSelectableText runs={list()} {...base} />);

    expect(native.props.at(-1)!.tabStops).toBe(first.tabStops);
  });

  it('sends new runs once the content really changes', () => {
    const { rerender } = render(<MvSelectableText runs={list()} {...base} />);
    const first = native.props.at(-1)!;

    rerender(<MvSelectableText runs={[...list(), { text: ' more', indent: 24 }]} {...base} />);

    expect(native.props.at(-1)!.runs).not.toBe(first.runs);
    expect(native.props.at(-1)!.runs).toHaveLength(4);
  });

  it('keeps run colors converted once across equal re-renders', () => {
    const colored = (): SelectableRun[] => [{ text: 'head', color: '#7a7a82' }];
    const { rerender } = render(<MvSelectableText runs={colored()} {...base} />);
    const first = native.props.at(-1)!;

    rerender(<MvSelectableText runs={colored()} {...base} />);

    expect(native.props.at(-1)!.runs).toBe(first.runs);
  });
});
