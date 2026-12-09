// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NotesSubmitBar } from '../NotesSubmitBar';

describe('NotesSubmitBar', () => {
  it('uses the singular "note" at one of one', () => {
    render(<NotesSubmitBar total={1} filled={1} onSubmit={() => {}} />);
    expect(screen.getByTestId('editor-submit-review')).toHaveTextContent('1 of 1 agent note filled');
  });

  it('disables the submit button when no note has text yet', () => {
    render(<NotesSubmitBar total={2} filled={0} onSubmit={() => {}} />);
    expect(screen.getByTestId('editor-submit-review-btn')).toBeDisabled();
  });
});
