import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const View = ({ children, testID, className }: { children?: React.ReactNode; testID?: string; className?: string }) =>
    React.createElement('div', { 'data-testid': testID, className: className ?? '' }, children);
  return { ...actual, View };
});

import { CodeBoxes } from '../code-boxes';

describe('CodeBoxes', () => {
  it('renders exactly 6 cells', () => {
    const { getByTestId } = render(<CodeBoxes />);
    for (let i = 0; i < 6; i++) {
      expect(getByTestId(`code-boxes-${i}`)).toBeTruthy();
    }
    expect(() => getByTestId('code-boxes-6')).toThrow();
  });

  it('renders empty cells when no chars are given', () => {
    const { getByTestId } = render(<CodeBoxes />);
    expect(getByTestId('code-boxes-0').textContent).toBe('');
    expect(getByTestId('code-boxes-5').textContent).toBe('');
  });

  it('renders each provided character in its cell', () => {
    const { getByTestId } = render(<CodeBoxes chars={['A', 'B', 'C']} />);
    expect(getByTestId('code-boxes-0').textContent).toBe('A');
    expect(getByTestId('code-boxes-1').textContent).toBe('B');
    expect(getByTestId('code-boxes-2').textContent).toBe('C');
    expect(getByTestId('code-boxes-3').textContent).toBe('');
  });

  it('shows a focus ring on the focused cell and not on others', () => {
    const { getByTestId } = render(<CodeBoxes chars={['A', 'B']} focus={1} />);
    expect(getByTestId('code-boxes-1').className).toContain('border-2 border-mv-accent');
    expect(getByTestId('code-boxes-0').className).toContain('border-hairline border-mv-border');
    expect(getByTestId('code-boxes-0').className).not.toContain('border-mv-accent');
  });

  it('shows no focus ring on any cell when focus is not given', () => {
    const { getByTestId } = render(<CodeBoxes chars={['A']} />);
    for (let i = 0; i < 6; i++) {
      expect(getByTestId(`code-boxes-${i}`).className).toContain('border-hairline border-mv-border');
    }
  });
});
