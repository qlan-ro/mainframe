import { expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useOverlaysStore } from '@/store/overlays';
import { mfToast } from '@/lib/toast';
import { LazyReviewPanel } from '../LazyReviewPanel';

const state = vi.hoisted(() => ({ fail: true }));

// Reading `ReviewPanel` throws while `fail` is set, which rejects the dynamic
// import the same way a missing chunk does.
vi.mock('../ReviewPanel', () => ({
  get ReviewPanel() {
    if (state.fail) throw new Error('Failed to fetch dynamically imported module');
    return () => <div data-testid="review-panel-stub" />;
  },
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

const setOpen = (open: boolean) => act(async () => useOverlaysStore.getState().setReviewOpen(open));

it('loads the panel on open, recovers from a failed chunk on the next open, and stays mounted once closed', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  render(<LazyReviewPanel />);
  await setOpen(true);
  await vi.waitFor(() => expect(mfToast.error).toHaveBeenCalledTimes(1));
  expect(useOverlaysStore.getState().reviewOpen).toBe(false);

  state.fail = false;
  await setOpen(false);
  expect(screen.queryByTestId('review-panel-stub')).toBeNull();

  await setOpen(true);
  expect(await screen.findByTestId('review-panel-stub')).toBeInTheDocument();
  await setOpen(false);
  expect(screen.getByTestId('review-panel-stub')).toBeInTheDocument();
});
