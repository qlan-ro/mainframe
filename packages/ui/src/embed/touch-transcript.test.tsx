import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { DiffBody } from '@/features/chat/tools/bodies/DiffBody';
import { installTouchTranscript } from './touch-transcript';

afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('reveals only the active gate field after the keyboard resizes the viewport', () => {
  const viewport = new EventTarget();
  vi.stubGlobal('visualViewport', viewport);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  document.body.innerHTML = '<div data-chat-gate><input data-slot="questionnaire-input"></div><textarea></textarea>';
  const field = document.querySelector('input')!;
  field.scrollIntoView = vi.fn();

  installTouchTranscript();
  field.focus();
  viewport.dispatchEvent(new Event('resize'));
  frames.shift()!(0);
  expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });

  viewport.dispatchEvent(new Event('resize'));
  document.querySelector('textarea')!.focus();
  frames.shift()!(0);
  expect(field.scrollIntoView).toHaveBeenCalledTimes(1);
  viewport.dispatchEvent(new Event('resize'));
  expect(frames).toHaveLength(0);
});

it.each([false, true])('wraps code and fades tables by default only on touch (%s)', (touch) => {
  if (touch) installTouchTranscript();
  const url = 'https://example.test/' + 'a'.repeat(160);
  const { container } = render(
    <TooltipProvider>
      <MarkdownBody
        text={[
          '```text\nA long line\nb\nc\nd\n```',
          `[${url}](${url})`,
          '| A | B |\n| --- | --- |\n| 1 | 2 |',
          '![Garden](https://example.test/garden.png)',
        ].join('\n\n')}
      />
      <DiffBody
        id="fixture"
        testId="fixture"
        hunks={[{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-old', '+new'] }]}
      />
    </TooltipProvider>,
  );
  for (const [index, toggle] of ['chat-code-wrap', 'fixture-wrap'].entries()) {
    const block = container.querySelectorAll('[data-slot="code-block-content"]')[index]!;
    expect(block.hasAttribute('data-wrap'), toggle).toBe(touch);
    fireEvent.click(screen.getByTestId(toggle));
    expect(block.hasAttribute('data-wrap'), toggle).toBe(!touch);
  }
  const table = screen.getByRole('region', { name: 'Table' });
  expect(table).toHaveAttribute('data-slot', 'markdown-table-scroll');
  expect(table).toHaveAttribute('tabindex', '0');
  expect(table.classList.contains('scroll-fade-x')).toBe(touch);
  expect(screen.getByRole('link', { name: url })).toHaveAttribute('href', url);
  expect(container.querySelector('[data-image-frame]')).toContainElement(screen.getByAltText('Garden'));
});
