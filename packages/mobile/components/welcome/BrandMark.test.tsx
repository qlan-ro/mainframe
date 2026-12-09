import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BrandMark } from './BrandMark';

vi.mock('react-native-reanimated', async () => ({
  default: { View: (await import('react-native')).View },
  Easing: { linear: vi.fn() },
  Extrapolation: { CLAMP: 'clamp' },
  interpolate: () => 1,
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withRepeat: vi.fn(),
  withTiming: vi.fn(),
}));

it('keeps the contact shadow at 55% black before animated opacity', () => {
  const { getByTestId } = render(<BrandMark />);
  expect(getByTestId('brand-mark-shadow')).toHaveStyle({
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  });
});
