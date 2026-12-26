import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-reanimated', () => ({
  default: { View: () => null },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withTiming: (value: number) => value,
}));
vi.mock('../../../lib/daemon-http', () => ({
  withDaemon: (run: (http: unknown) => unknown) =>
    run({ apiBase: () => 'https://worker.example', request: async () => ({ enabled: false }) }),
}));

import { RequestPreviews } from '../RequestPreviews';

it('says what notifications still carry with request details off', async () => {
  render(<RequestPreviews />);
  expect(await screen.findByRole('switch')).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByTestId('group-footer')).toHaveTextContent(
    /With this off, notifications can still include the names of delegated sessions and an agent’s last message\./,
  );
});
