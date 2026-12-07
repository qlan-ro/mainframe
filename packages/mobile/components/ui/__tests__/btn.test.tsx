import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { Btn } from '../btn';

describe('Btn', () => {
  it('applies primary text color', () => {
    const { getByTestId } = render(<Btn kind="primary">Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-on-accent');
  });

  it('applies tinted text color', () => {
    const { getByTestId } = render(<Btn kind="tinted">Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-accent');
  });

  it('applies secondary text color', () => {
    const { getByTestId } = render(<Btn kind="secondary">Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-text');
  });

  it('applies danger text color', () => {
    const { getByTestId } = render(<Btn kind="danger">Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-red');
  });

  it('defaults to secondary text color when no kind is given', () => {
    const { getByTestId } = render(<Btn>Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-text');
  });

  it('uses the compact text size when small is set', () => {
    const { getByTestId } = render(<Btn small>Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-15');
  });

  it('uses the default text size when small is not set', () => {
    const { getByTestId } = render(<Btn>Go</Btn>);
    expect(getByTestId('btn').querySelector('span')?.className).toContain('text-mv-17');
  });

  it('fires onPress exactly once when pressed', () => {
    const onPress = vi.fn();
    const { getByTestId } = render(<Btn onPress={onPress}>Go</Btn>);
    fireEvent.click(getByTestId('btn'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders string children wrapped in Text', () => {
    const { getByTestId } = render(<Btn>Continue</Btn>);
    expect(getByTestId('btn').textContent).toBe('Continue');
  });

  it('renders non-string children unwrapped', () => {
    const { getByTestId } = render(
      <Btn testID="custom-btn">
        <span data-testid="icon">*</span>
      </Btn>,
    );
    expect(getByTestId('icon')).toBeTruthy();
  });

  it('honors a custom testID', () => {
    const { getByTestId } = render(<Btn testID="save-btn">Save</Btn>);
    expect(getByTestId('save-btn')).toBeTruthy();
  });

  it('defaults to the "btn" testID', () => {
    const { getByTestId } = render(<Btn>Go</Btn>);
    expect(getByTestId('btn')).toBeTruthy();
  });
});
