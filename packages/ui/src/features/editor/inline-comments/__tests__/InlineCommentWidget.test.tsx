import { describe, expect, it, vi } from 'vitest';
import { render as rtlRender, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import userEvent from '@testing-library/user-event';
import { InlineCommentWidget } from '../InlineCommentWidget';

const render = (ui: Parameters<typeof rtlRender>[0]) => rtlRender(ui, { wrapper: TooltipProvider });

const defaultProps = {
  text: '',
  onTextChange: () => undefined,
  onSave: () => undefined,
  onClose: () => undefined,
};

describe('InlineCommentWidget', () => {
  it('renders both lines in the snippet block when the quoted line has changed', () => {
    render(
      <InlineCommentWidget
        {...defaultProps}
        lineContent={'const a = 1\nconst b = 2'}
        lineNumber={4}
        notice="Line changed"
      />,
    );
    expect(screen.getByTestId('editor-comment-widget-snippet')).toBeTruthy();
    expect(screen.getByText('const a = 1')).toBeTruthy();
    expect(screen.getByText('const b = 2')).toBeTruthy();
  });

  it.each([
    { name: 'a range', props: { lineNumber: 4, endLine: 5 }, label: 'L4–5 · Ctrl+↩ to add' },
    { name: 'one line', props: { lineNumber: 4 }, label: 'L4 · Ctrl+↩ to add' },
    { name: 'no position and an over-cap empty quote', props: { lineContent: '' }, label: null },
  ])('labels $name', ({ props, label }) => {
    render(<InlineCommentWidget {...defaultProps} {...props} />);
    expect(screen.queryByText(/^L\d/)?.textContent ?? null).toBe(label);
    expect(screen.queryByTestId('editor-comment-widget-snippet')).toBeNull();
  });

  it.each([
    { text: '', enabled: false },
    { text: 'my review note', enabled: true },
  ])('Add to message works only with text (text=$text)', async ({ text, enabled }) => {
    const onSave = vi.fn();
    render(<InlineCommentWidget {...defaultProps} text={text} onSave={onSave} />);
    expect(screen.getByTestId('editor-comment-widget-save').hasAttribute('aria-disabled')).toBe(!enabled);
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add to message' }));
    expect(onSave).toHaveBeenCalledTimes(enabled ? 1 : 0);
  });

  it('typing reports text changes, plain Enter does not save, ⌘↩ does', async () => {
    const onSave = vi.fn();
    const onTextChange = vi.fn();
    render(<InlineCommentWidget {...defaultProps} text="note" onSave={onSave} onTextChange={onTextChange} />);
    const textarea = screen.getByTestId('editor-comment-widget-input');
    await userEvent.type(textarea, 'a{Enter}');
    expect(onTextChange).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.type(textarea, '{Meta>}{Enter}{/Meta}');
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
