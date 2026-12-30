// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadOnOpen, usePreload } from '../load-on-open';
import { mfToast } from '../toast';

function Page({ name }: { name: string; close: () => void }) {
  return <p>{name}</p>;
}
const flush = () => act(async () => undefined);

beforeEach(() => void vi.restoreAllMocks());

it('loads once, and draws at once from then on', async () => {
  const load = vi.fn(async () => Page);
  const Late = loadOnOpen(load, () => undefined);
  const first = render(<Late name="First" close={() => undefined} />);
  expect(screen.queryByText('First')).toBeNull();
  await flush();
  expect(screen.getByText('First')).toBeVisible();
  first.unmount();
  render(<Late name="Second" close={() => undefined} />);
  expect(screen.getByText('Second')).toBeVisible();
  expect(load).toHaveBeenCalledTimes(1);
});

it('closes with a notice when the code can’t be loaded, and tries again on the next open', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const notice = vi.spyOn(mfToast, 'error').mockImplementation(() => '');
  const load = vi.fn(async () => Page).mockRejectedValueOnce(new Error('gone'));
  const Late = loadOnOpen<Parameters<typeof Page>[0]>(load, ({ close }) => close());
  const close = vi.fn();
  const first = render(<Late name="Page" close={close} />);
  await flush();
  expect(close).toHaveBeenCalledTimes(1);
  expect(notice).toHaveBeenCalledTimes(1);
  first.unmount();
  render(<Late name="Page" close={close} />);
  await flush();
  expect(screen.getByText('Page')).toBeVisible();
});

it('is ready for a host that was there before the preload', async () => {
  vi.useFakeTimers();
  const Late = loadOnOpen(
    async () => Page,
    () => undefined,
  );
  function Host({ open }: { open: boolean }) {
    usePreload(Late);
    const ready = Late.useReady(open, () => undefined);
    return open && ready ? <Late name="Page" close={() => undefined} /> : <p>Behind</p>;
  }
  const { rerender } = render(<Host open={false} />);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  rerender(<Host open />);
  expect(screen.getByText('Page')).toBeVisible();
  vi.useRealTimers();
});
