import { describe, it, expect } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { changesOptions, emit, renderStrip, state } from './bottom-strip-fixture';

describe('ChangesButton', () => {
  const some = { files: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }], totalAdditions: 22, totalDeletions: 1 };

  it('reads the branch once, not again with the changes', () => {
    renderStrip();
    expect(changesOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: 'p1', chatId: 'chat-1', withBranch: false }),
    );
  });

  it('is hidden with no changes', () => {
    renderStrip();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it.each([
    ['loading', { loading: true, error: false }],
    ['failed', { loading: false, error: true }],
  ])('claims nothing while the changes are %s', (_name, status) => {
    state.mockChanges = { ...some, ...status };
    renderStrip();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it('shows the counts, lists the files and opens the diff', () => {
    state.mockChanges = { ...some, loading: false, error: false };
    renderStrip();
    const button = screen.getByTestId('composer-changes');
    expect(button).toHaveTextContent('+22−1');
    expect(button).toHaveAttribute('aria-label', 'Changes: 2 changed files');

    fireEvent.click(button);
    expect(screen.getByText('src/b.ts', { selector: 'bdi' }).closest('[title]')).toHaveAttribute('title', 'src/b.ts');
    expect(screen.getByText('Changes · 2 files')).toBeInTheDocument();
    expect(screen.getByText('+22 −1 across 2 files')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('composer-changes-open-diff'));
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-review' });
  });

  it('shortens paths and shows full names when two suffixes collide', () => {
    const files = ['first/src/a.ts', 'second/src/a.ts', String.raw`first\src\b.ts`].map((path) => ({ path }));
    state.mockChanges = { ...some, files, loading: false, error: false };
    renderStrip();
    fireEvent.click(screen.getByTestId('composer-changes'));
    expect(screen.getByText('first/src/a.ts', { selector: 'bdi' })).toBeVisible();
    expect(screen.getByText('second/src/a.ts', { selector: 'bdi' })).toBeVisible();
    const shortened = screen.getByText('src/b.ts', { selector: 'bdi' });
    expect(shortened).toHaveAttribute('aria-hidden', 'true');
    const original = String.raw`first\src\b.ts`;
    expect(shortened.parentElement).toHaveAttribute('title', original);
    expect(screen.getByText(original)).toHaveClass('sr-only');
    expect(screen.queryByRole('img', { name: original })).not.toBeInTheDocument();
  });

  it('counts files where the daemon reports no lines, instead of a false zero', () => {
    state.mockChanges = { files: [{ path: 'a.ts' }], loading: false, error: false };
    renderStrip();
    expect(screen.getByTestId('composer-changes')).toHaveTextContent('1 changed file');
  });

  it('caps the list and says how many more there are', () => {
    state.mockChanges = {
      files: Array.from({ length: 11 }, (_, i) => ({ path: `f${i}.ts` })),
      loading: false,
      error: false,
    };
    renderStrip();
    fireEvent.click(screen.getByTestId('composer-changes'));
    expect(screen.getByText('f7.ts')).toBeInTheDocument();
    expect(screen.queryByText('f8.ts')).toBeNull();
    expect(screen.getByText('and 3 more')).toBeInTheDocument();
  });
});
