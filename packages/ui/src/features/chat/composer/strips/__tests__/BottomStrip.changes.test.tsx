import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { emit, renderStrip, state } from './bottom-strip-fixture';

const KNOWN = { loading: false, error: false };
const some = { ...KNOWN, files: [{ path: 'src/a.ts' }], totalAdditions: 22, totalDeletions: 1 };
const shown = (path: string) => screen.getByText(path, { selector: 'bdi' });

describe('ChangesButton', () => {
  it.each([
    ['there are no changes', { ...KNOWN, files: [] }],
    ['the changes are loading', { ...some, loading: true }],
    ['the changes failed', { ...some, error: true }],
  ])('claims nothing while %s', (_name, changes) => {
    state.mockChanges = changes;
    renderStrip();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it('shows the counts, lists the files and opens the diff', () => {
    state.mockChanges = some;
    renderStrip();
    const button = screen.getByRole('button', { name: 'Changes: 1 changed file' });
    expect(button).toHaveTextContent('+22−1');

    fireEvent.click(button);
    expect(shown('src/a.ts').closest('[title]')).toHaveAttribute('title', 'src/a.ts');
    expect(screen.getByText('Changes · 1 file')).toBeInTheDocument();
    expect(screen.getByText('+22 −1 across 1 file')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('composer-changes-open-diff'));
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-review' });
  });

  it('shortens paths and shows full names when two suffixes collide', () => {
    const original = String.raw`first\src\b.ts`;
    const files = ['first/src/a.ts', 'second/src/a.ts', original].map((path) => ({ path }));
    state.mockChanges = { ...some, files };
    renderStrip();
    fireEvent.click(screen.getByTestId('composer-changes'));
    expect(shown('first/src/a.ts')).toBeVisible();
    expect(shown('second/src/a.ts')).toBeVisible();
    expect(shown('src/b.ts')).toHaveAttribute('aria-hidden', 'true');
    expect(shown('src/b.ts').parentElement).toHaveAttribute('title', original);
    expect(screen.getByText(original)).toHaveClass('sr-only');
  });

  it('counts files where the daemon reports no lines, and caps the list with how many more', () => {
    state.mockChanges = { ...KNOWN, files: Array.from({ length: 11 }, (_, i) => ({ path: `f${i}.ts` })) };
    renderStrip();
    expect(screen.getByTestId('composer-changes')).toHaveTextContent(/^11 changed files$/);
    fireEvent.click(screen.getByTestId('composer-changes'));
    expect(screen.getByText('Changes · 11 files')).toBeInTheDocument();
    expect(screen.getByText('f7.ts')).toBeInTheDocument();
    expect(screen.queryByText('f8.ts')).toBeNull();
    expect(screen.getByText('and 3 more')).toBeInTheDocument();
  });
});
