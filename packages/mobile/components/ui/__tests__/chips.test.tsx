import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Lock: Icon, Server: Icon };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const View = ({
    children,
    testID,
    style,
    className,
  }: {
    children?: React.ReactNode;
    testID?: string;
    style?: React.CSSProperties;
    className?: string;
  }) => React.createElement('div', { 'data-testid': testID, style, className: className ?? '' }, children);
  return { ...actual, View };
});
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({
    testID,
    style,
    children,
  }: {
    testID?: string;
    style?: unknown;
    children?: React.ReactNode;
  }) => {
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    return React.createElement('div', { 'data-testid': testID, style: flat }, children);
  };
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});

import { AdapterChip, ConnDot, ServerChip } from '../chips';

describe('AdapterChip', () => {
  it('renders the Claude spark logo in the Claude tint', () => {
    const { getByTestId } = render(<AdapterChip adapter="claude" />);
    const chip = getByTestId('adapter-chip');
    expect(chip.textContent).toBe('');
    const paths = chip.querySelectorAll('svg path');
    expect(paths.length).toBe(12);
    expect((paths[0] as SVGElement).getAttribute('fill')).toBe('#d97757');
  });

  it('renders the Codex blossom logo in the Codex tint', () => {
    const { getByTestId } = render(<AdapterChip adapter="codex" />);
    const chip = getByTestId('adapter-chip');
    expect(chip.textContent).toBe('');
    const path = chip.querySelector('svg path') as SVGElement;
    expect(path.getAttribute('fill')).toBe('#0e9888');
  });

  it('renders the Gemini spark logo in the Gemini tint', () => {
    const { getByTestId } = render(<AdapterChip adapter="gemini" />);
    const path = getByTestId('adapter-chip').querySelector('svg path') as SVGElement;
    expect(path.getAttribute('fill')).toBe('#3574f0');
  });

  it('renders the Grok mark rather than the Claude fallback', () => {
    const { getByTestId } = render(<AdapterChip adapter="grok" />);
    const paths = getByTestId('adapter-chip').querySelectorAll('svg path');
    expect(paths.length).toBe(1);
    expect((paths[0] as SVGElement).getAttribute('fill')).toBe('#71767b');
  });

  it('renders the opencode chevrons stroked in the opencode tint', () => {
    const { getByTestId } = render(<AdapterChip adapter="opencode" />);
    const chip = getByTestId('adapter-chip');
    const polylines = chip.querySelectorAll('svg polyline');
    expect(polylines.length).toBe(2);
    expect(chip.querySelector('svg')?.getAttribute('stroke')).toBe('#a855f7');
  });

  it('falls back to the Claude mark for an unknown adapter', () => {
    const { getByTestId } = render(<AdapterChip adapter="mystery" />);
    const paths = getByTestId('adapter-chip').querySelectorAll('svg path');
    expect(paths.length).toBe(12);
    expect((paths[0] as SVGElement).getAttribute('fill')).toBe('#d97757');
  });
});

describe('ServerChip', () => {
  it('is stable across renders for the same server id', () => {
    const first = render(<ServerChip d={{ id: 'srv-alpha', label: 'Alpha' }} testID="chip-a" />);
    const second = render(<ServerChip d={{ id: 'srv-alpha', label: 'Alpha' }} testID="chip-b" />);
    const colorA = (first.getByTestId('chip-a').querySelector('span') as HTMLElement).style.color;
    const colorB = (second.getByTestId('chip-b').querySelector('span') as HTMLElement).style.color;
    expect(colorA).toBe(colorB);
    expect(colorA).toBe('rgb(168, 85, 247)');
  });

  it('produces a different tint for a different server id', () => {
    const alpha = render(<ServerChip d={{ id: 'srv-alpha', label: 'Alpha' }} testID="chip-alpha" />);
    const beta = render(<ServerChip d={{ id: 'srv-beta', label: 'Beta' }} testID="chip-beta" />);
    const colorAlpha = (alpha.getByTestId('chip-alpha').querySelector('span') as HTMLElement).style.color;
    const colorBeta = (beta.getByTestId('chip-beta').querySelector('span') as HTMLElement).style.color;
    expect(colorBeta).toBe('rgb(224, 103, 157)');
    expect(colorAlpha).not.toBe(colorBeta);
  });
});

describe('ConnDot', () => {
  it('renders a spin element for connecting', () => {
    const { getByTestId } = render(<ConnDot status="connecting" />);
    expect(getByTestId('conn-dot')).toBeTruthy();
  });

  it('renders a lock icon for needs-repair', () => {
    const { getByTestId, container } = render(<ConnDot status="needs-repair" />);
    expect(getByTestId('conn-dot')).toBeTruthy();
    expect(container.querySelector('span[data-testid="conn-dot"]')).toBeTruthy();
  });

  it('renders a green dot for connected', () => {
    const { getByTestId } = render(<ConnDot status="connected" />);
    expect(getByTestId('conn-dot').className).toContain('bg-mv-green');
  });

  it('renders a red dot for unreachable', () => {
    const { getByTestId } = render(<ConnDot status="unreachable" />);
    expect(getByTestId('conn-dot').className).toContain('bg-mv-red');
  });
});
