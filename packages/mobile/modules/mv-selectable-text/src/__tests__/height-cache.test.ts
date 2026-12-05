import { describe, it, expect, beforeEach, vi } from 'vitest';

// `MvSelectableText.tsx` calls `requireNativeView` at module load time; that native
// bridge isn't available under jsdom, so stub it the same way MarkdownText.test.tsx
// stubs the module for its own tests.
vi.mock('expo', () => ({ requireNativeView: () => () => null, requireOptionalNativeModule: () => ({}) }));

import { heightCacheKey, __clearHeightCache } from '../MvSelectableText';

// The impl joins run text with an escaped NUL byte, not a plain space, so a two-run
// paragraph can never collide with a single run of the concatenated text.
const SEP = '\u0000';

describe('heightCacheKey', () => {
  beforeEach(() => {
    __clearHeightCache();
  });

  it('formats the key as width|fontSize|lineHeight|text, NUL-joining run text', () => {
    const key = heightCacheKey([{ text: 'foo' }, { text: 'bar' }], 15.5, 23.5, 358);

    expect(key).toBe(`358|15.5|23.5|foo${SEP}bar`);
  });

  it('is referentially stable across separate calls with equal inputs', () => {
    const runs = [{ text: 'Hello world' }];

    expect(heightCacheKey(runs, 16, 24, 300)).toBe(heightCacheKey(runs, 16, 24, 300));
  });

  it('changes when the run text changes', () => {
    const key = heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 358);

    expect(key).not.toBe(heightCacheKey([{ text: 'World' }], 15.5, 23.5, 358));
  });

  it('changes when fontSize changes and nothing else does', () => {
    const key = heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 358);

    expect(key).not.toBe(heightCacheKey([{ text: 'Hello' }], 16, 23.5, 358));
  });

  it('changes when lineHeight changes and nothing else does', () => {
    const key = heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 358);

    expect(key).not.toBe(heightCacheKey([{ text: 'Hello' }], 15.5, 24, 358));
  });

  it('changes when width changes and nothing else does', () => {
    const key = heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 358);

    expect(key).not.toBe(heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 359));
  });

  it('is unaffected by styling flags that do not change the rendered text', () => {
    const plain = heightCacheKey([{ text: 'Hello' }], 15.5, 23.5, 358);
    const styled = heightCacheKey(
      [{ text: 'Hello', bold: true, italic: true, code: true, link: 'https://x.dev' }],
      15.5,
      23.5,
      358,
    );

    expect(styled).toBe(plain);
  });

  it('distinguishes a two-run paragraph from a single run with the concatenated text', () => {
    const twoRuns = heightCacheKey([{ text: 'foo' }, { text: 'bar' }], 15.5, 23.5, 358);
    const oneRun = heightCacheKey([{ text: 'foobar' }], 15.5, 23.5, 358);

    expect(twoRuns).toBe(`358|15.5|23.5|foo${SEP}bar`);
    expect(oneRun).toBe('358|15.5|23.5|foobar');
    expect(twoRuns).not.toBe(oneRun);
  });

  it('produces a stable key for an empty runs array', () => {
    expect(heightCacheKey([], 15.5, 23.5, 358)).toBe('358|15.5|23.5|');
  });

  it('separates blocks whose text matches but whose paragraph layout differs', () => {
    const flat = heightCacheKey([{ text: 'item' }], 15.5, 23.5, 358);
    const indented = heightCacheKey([{ text: 'item', indent: 48, firstIndent: 24 }], 15.5, 23.5, 358);
    const marked = heightCacheKey([{ text: 'item', marker: true }], 15.5, 23.5, 358);

    expect(new Set([flat, indented, marked]).size).toBe(3);
  });

  it('separates view-level layouts, such as an unwrapped code body, from a wrapping paragraph', () => {
    const wrapping = heightCacheKey([{ text: 'code' }], 12, 19, 358);

    expect(heightCacheKey([{ text: 'code' }], 12, 19, 358, 'nowrap')).not.toBe(wrapping);
    expect(heightCacheKey([{ text: 'code' }], 12, 19, 358, '')).toBe(wrapping);
  });
});
