import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { KeepAwake } from '../KeepAwake';

const preference = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tauri/bridge', () => ({ tunnelKeepAwake: preference }));

it('hides the switch when the host cannot keep a Mac awake', async () => {
  preference.mockResolvedValue(null);
  await act(async () => {
    render(<KeepAwake />);
  });
  expect(screen.queryByRole('switch')).toBeNull();
});

it('keeps the previous choice on failure and restores the saved choice after reopening', async () => {
  let saved = false;
  preference.mockImplementation(async (next?: boolean) => (saved = next ?? saved));
  const view = render(<KeepAwake />);
  const toggle = await screen.findByRole('switch', { name: 'Keep this Mac awake' });
  expect(toggle).not.toBeChecked();
  preference.mockRejectedValueOnce(new Error('unavailable'));
  fireEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('Still off');
  expect(toggle).not.toBeChecked();
  await act(async () => fireEvent.click(toggle));
  expect(screen.queryByRole('alert')).toBeNull();
  view.unmount();
  render(<KeepAwake />);
  const restored = await screen.findByRole('switch');
  expect(restored).toBeChecked();
  await act(async () => fireEvent.click(restored));
  expect(restored).not.toBeChecked();
});
