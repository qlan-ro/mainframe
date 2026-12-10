/**
 * ReviewScopeSwitcher tests.
 *
 * Radix `TabsTrigger` activates on mouse-down, not click, so the interactions
 * here are `fireEvent.mouseDown` — a `userEvent.click` selects nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { ReviewScopeSwitcher } = await import('../ReviewScopeSwitcher');

describe('ReviewScopeSwitcher', () => {
  it('renders one option per scope with its own testid', () => {
    render(<ReviewScopeSwitcher scope="uncommitted" onScopeChange={vi.fn()} />);
    expect(screen.getByTestId('review-scope-session').textContent).toBe('Session');
    expect(screen.getByTestId('review-scope-uncommitted').textContent).toBe('Uncommitted');
    expect(screen.getByTestId('review-scope-branch').textContent).toBe('Branch');
  });

  it('carries an accessible name so the three unlabelled words have a subject', () => {
    render(<ReviewScopeSwitcher scope="uncommitted" onScopeChange={vi.fn()} />);
    expect(screen.getByRole('tablist', { name: 'Change scope' })).toBeInTheDocument();
  });
});
