import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useInstructionDraft } from '../use-instruction-draft';

it('keeps edits made on a return visit while the earlier save finishes', async () => {
  let finish!: () => void;
  const request = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const visit = () =>
    renderHook((current: string) => useInstructionDraft('return', current, () => request), {
      initialProps: 'Original',
    });
  const first = visit();
  act(() => first.result.current.change('Edited'));
  act(() => void first.result.current.save());
  first.unmount();
  const next = visit();
  act(() => next.result.current.change('Edited again'));
  await act(async () => finish());
  next.rerender('Edited');
  expect(next.result.current).toMatchObject({ text: 'Edited again', dirty: true, stale: false });
});

it('recognizes saved instructions after losing the response without hiding a later change', async () => {
  const { result, rerender } = renderHook(
    (current: string) =>
      useInstructionDraft('retry', current, async () => {
        throw new Error('Offline');
      }),
    { initialProps: 'Original' },
  );
  act(() => result.current.change('Edited'));
  await act(() => result.current.save());
  expect(result.current.error).toBe('Offline');
  rerender('Edited');
  expect(result.current).toMatchObject({ text: 'Edited', dirty: false, stale: false, error: '' });
  rerender('Later');
  expect(result.current.text).toBe('Later');
});
