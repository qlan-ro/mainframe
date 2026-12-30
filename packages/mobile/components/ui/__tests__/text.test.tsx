import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

import { Text, TextInput } from '../text';

describe('Text', () => {
  it('caps font scaling at 1.3 when no maxFontSizeMultiplier is given', () => {
    const { getByTestId } = render(<Text testID="label">Hello</Text>);
    expect(getByTestId('label').getAttribute('data-max-font-scale')).toBe('1.3');
  });

  it('uses the caller-provided maxFontSizeMultiplier instead of the default', () => {
    const { getByTestId } = render(
      <Text testID="label" maxFontSizeMultiplier={2}>
        Hello
      </Text>,
    );
    expect(getByTestId('label').getAttribute('data-max-font-scale')).toBe('2');
  });

  it('forwards other props through', () => {
    const style = { color: 'red' };
    const { getByTestId } = render(
      <Text testID="label" style={style}>
        Hello
      </Text>,
    );
    const el = getByTestId('label');
    expect(el.textContent).toBe('Hello');
    expect(el.style.color).toBe('red');
  });
});

describe('TextInput', () => {
  it('caps font scaling at 1.3 when no maxFontSizeMultiplier is given', () => {
    const { getByTestId } = render(<TextInput testID="input" />);
    expect(getByTestId('input').getAttribute('data-max-font-scale')).toBe('1.3');
  });

  it('uses the caller-provided maxFontSizeMultiplier instead of the default', () => {
    const { getByTestId } = render(<TextInput testID="input" maxFontSizeMultiplier={2} />);
    expect(getByTestId('input').getAttribute('data-max-font-scale')).toBe('2');
  });

  it('forwards other props through', () => {
    const { getByTestId } = render(<TextInput testID="input" value="hi" maxLength={5} />);
    const el = getByTestId('input') as HTMLInputElement;
    expect(el.value).toBe('hi');
    expect(el.maxLength).toBe(5);
  });
});
