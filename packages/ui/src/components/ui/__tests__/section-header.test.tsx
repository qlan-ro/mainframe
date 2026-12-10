import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SectionHeader } from '../section-header';

describe('SectionHeader', () => {
  it('renders the trailing slot alongside the label', () => {
    render(
      <SectionHeader data-testid="sh" trailing={<button data-testid="sh-more">More</button>}>
        Favorites
      </SectionHeader>,
    );
    expect(screen.getByTestId('sh-more')).toBeInTheDocument();
  });
});
