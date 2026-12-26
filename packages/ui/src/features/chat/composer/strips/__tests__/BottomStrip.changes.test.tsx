import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { emit, renderStrip, state } from './bottom-strip-fixture';

const KNOWN = { pending: false, error: false };
const some = { ...KNOWN, files: [{ path: 'src/a.ts' }], totalAdditions: 22, totalDeletions: 1 };
describe('ChangesButton', () => {
  it.each([
    ['there are no changes', { ...KNOWN, files: [] }],
    ['the changes are not known yet', { ...some, pending: true }],
    ['the changes failed', { ...some, error: true }],
  ])('claims nothing while %s', (_name, changes) => {
    state.mockChanges = changes;
    renderStrip();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it('opens review directly from the counts', () => {
    state.mockChanges = some;
    renderStrip();
    const button = screen.getByRole('button', { name: 'Review 1 file' });
    expect(button).toHaveTextContent('+22−1');

    fireEvent.click(button);
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-review' });
  });

  it('counts files where the daemon reports no lines', () => {
    state.mockChanges = { ...KNOWN, files: Array.from({ length: 11 }, (_, i) => ({ path: `f${i}.ts` })) };
    renderStrip();
    expect(screen.getByTestId('composer-changes')).toHaveTextContent(/^Review 11 files$/);
  });
});
