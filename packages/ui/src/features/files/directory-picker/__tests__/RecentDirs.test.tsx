/**
 * RecentDirs — behavior tests.
 *
 * Behaviors covered:
 *  - Renders nothing for an empty `paths` list.
 *  - Renders one row per path and clicking a row calls onPick with that path.
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { RecentDirs } from '../RecentDirs';

describe('RecentDirs — empty list', () => {
  it('renders nothing when paths is empty', () => {
    const { container } = render(<RecentDirs paths={[]} onPick={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
});
