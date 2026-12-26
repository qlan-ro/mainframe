import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DiffHeader } from '../DiffHeader';

vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: vi.fn() }));

describe('DiffHeader', () => {
  it('fires onPrev / onNext and disables both buttons at zero changes', async () => {
    const user = userEvent.setup();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { rerender } = render(<DiffHeader fileName="file.ts" changeCount={1} onPrev={onPrev} onNext={onNext} />);
    expect(screen.getByText('1 changes')).toBeTruthy();
    await user.click(screen.getByTestId('diff-prev-change'));
    expect(onPrev).toHaveBeenCalledOnce();
    expect(onNext).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('diff-next-change'));
    expect(onNext).toHaveBeenCalledOnce();
    expect(onPrev).toHaveBeenCalledOnce();

    rerender(<DiffHeader fileName="file.ts" changeCount={0} onPrev={onPrev} onNext={onNext} />);
    expect(screen.getByTestId('diff-prev-change')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('diff-next-change')).toHaveAttribute('aria-disabled', 'true');
  });

  it('renders the Reveal button (diff-reveal) only when filePath is provided', () => {
    const { rerender } = render(
      <DiffHeader fileName="file.ts" changeCount={1} filePath="/src/file.ts" onPrev={vi.fn()} onNext={vi.fn()} />,
    );
    expect(screen.getByTestId('diff-reveal')).toBeTruthy();
    rerender(<DiffHeader fileName="file.ts" changeCount={1} onPrev={vi.fn()} onNext={vi.fn()} />);
    expect(screen.queryByTestId('diff-reveal')).toBeNull();
  });
});
