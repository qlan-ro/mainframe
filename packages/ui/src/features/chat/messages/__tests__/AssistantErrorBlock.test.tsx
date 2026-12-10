import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AssistantErrorBlock } from '../AssistantErrorBlock';

describe('AssistantErrorBlock', () => {
  it('splits only at the first blank line and keeps the rest verbatim', () => {
    render(<AssistantErrorBlock text={'Headline\n\nOpenAI: line one\n\nline two'} />);
    expect(screen.getByText('Headline')).toHaveClass('text-fail');
    const raw = screen.getByText(/OpenAI: line one/);
    expect(raw.textContent).toBe('OpenAI: line one\n\nline two');
    expect(raw).toHaveClass('whitespace-pre-wrap');
  });

  it('renders a message with no blank line exactly as before, with no second block', () => {
    const { container } = render(
      <AssistantErrorBlock text={'Selected model is at capacity.\nPlease try a different model.'} />,
    );
    expect(container.querySelectorAll('.font-mono')).toHaveLength(0);
    expect(screen.getByText(/Selected model is at capacity\./)).toHaveClass('text-fail');
  });

  it('treats an empty remainder as no split', () => {
    const { container } = render(<AssistantErrorBlock text={'Only a headline\n\n'} />);
    expect(container.querySelectorAll('.font-mono')).toHaveLength(0);
    expect(screen.getByText(/Only a headline/)).toHaveClass('text-fail');
  });
});
