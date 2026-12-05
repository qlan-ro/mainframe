import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { SmoothText } from '../SmoothText';

const LONG = 'Weighing the options for the cache layer. '.repeat(10);
const MORE = 'One more consideration.';
const shown = () => screen.getByTestId('t').textContent;
const frames = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const view = (text: string, running: boolean) => <SmoothText testID="t" text={text} running={running} />;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  (AccessibilityInfo as unknown as { reduceMotion: boolean }).reduceMotion = false;
});
afterEach(() => vi.useRealTimers());

describe('SmoothText', () => {
  it('reveals live text as a growing prefix, then all of it', () => {
    render(view(LONG, true));
    expect(shown()).toBe('');

    frames(100);
    expect(shown()!.length).toBeGreaterThan(0);
    expect(shown()!.length).toBeLessThan(LONG.length);
    expect(LONG.startsWith(shown()!)).toBe(true);

    frames(2000);
    expect(shown()).toBe(LONG);
  });

  it('shows text that is already complete at once', () => {
    render(view(LONG, false));
    expect(shown()).toBe(LONG);
  });

  it('finishes revealing a stream that completes with more text, without jumping', () => {
    const rendered = render(view(LONG, true));
    frames(80);
    const prefix = shown()!;

    rendered.rerender(view(LONG + MORE, false));
    expect(shown()).toBe(prefix);

    frames(2000);
    expect(shown()).toBe(LONG + MORE);
  });

  it('starts a live replacement over', () => {
    const rendered = render(view(LONG, true));
    frames(2000);
    expect(shown()).toBe(LONG);

    rendered.rerender(view(MORE, true));
    expect(shown()).toBe('');
    frames(2000);
    expect(shown()).toBe(MORE);
  });

  it('shows everything at once under reduced motion', async () => {
    (AccessibilityInfo as unknown as { reduceMotion: boolean }).reduceMotion = true;
    render(view(LONG, true));
    await act(async () => {});

    expect(shown()).toBe(LONG);
  });

  it('stops its frame loop when it unmounts', () => {
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame');
    const rendered = render(view(LONG, true));
    frames(50);
    const before = cancel.mock.calls.length;

    rendered.unmount();

    expect(cancel.mock.calls.length).toBeGreaterThan(before);
    const request = vi.spyOn(globalThis, 'requestAnimationFrame');
    frames(1000);
    expect(request).not.toHaveBeenCalled();
  });
});
