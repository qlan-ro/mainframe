import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewFileTree } from '../ReviewFileTree';

it('draws only nearby files even in a single large folder', () => {
  const files = Array.from({ length: 1000 }, (_, i) => ({ path: 'src/item-' + i }));
  render(<ReviewFileTree files={files} onSelectFile={vi.fn()} onRetry={vi.fn()} selectedFile={null} />);
  expect(screen.getByText('item-0')).toBeInTheDocument();
  expect(screen.getAllByTestId(/^review-file-row-/).length).toBeLessThan(150);
});
