import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('expo', () => ({
  requireOptionalNativeModule: () => null,
  requireNativeView: () => () => null,
}));

import { MvSelectableText } from '../MvSelectableText';

describe('MvSelectableText', () => {
  it('renders the fallback text when the native module is absent', () => {
    render(
      <MvSelectableText
        runs={[{ text: 'hello world' }]}
        color="#000000"
        linkColor="#0000ff"
        testID="transcript-paragraph"
      />,
    );

    expect(screen.getByText('hello world')).toBeTruthy();
    expect(screen.getByTestId('transcript-paragraph').tagName).toBe('SPAN');
  });
});
