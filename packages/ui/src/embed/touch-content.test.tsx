import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { DiffBody } from '@/features/chat/tools/bodies/DiffBody';

afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
});

it.each(['desktop', 'touch'])('sets the %s wrap default and lets readers override it', (density) => {
  if (density === 'touch') document.documentElement.dataset.transcriptDensity = density;
  const { container } = render(
    <TooltipProvider>
      <MarkdownBody text={'```text\nA long line\n```'} />
      <DiffBody
        id="fixture"
        testId="fixture"
        hunks={[{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-old', '+new'] }]}
      />
    </TooltipProvider>,
  );
  for (const [index, id] of ['chat-code-wrap', 'fixture-wrap'].entries()) {
    const content = container.querySelectorAll('[data-slot="code-block-content"]')[index];
    expect(content?.hasAttribute('data-wrap')).toBe(density === 'touch');
    fireEvent.click(screen.getByTestId(id));
    expect(content?.hasAttribute('data-wrap')).toBe(density === 'desktop');
  }
});

it.each(['desktop', 'touch'])('sets table overflow in %s density and preserves link and image hooks', (density) => {
  if (density === 'touch') document.documentElement.dataset.transcriptDensity = density;
  const url = 'https://example.test/' + 'a'.repeat(160);
  const { container } = render(
    <TooltipProvider>
      <MarkdownBody
        text={`[${url}](${url})\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Garden](https://example.test/garden.png)`}
      />
    </TooltipProvider>,
  );
  const region = screen.getByRole('region', { name: 'Table' });
  expect(region).toHaveAttribute('data-slot', 'markdown-table-scroll');
  expect(region).toHaveAttribute('tabindex', '0');
  expect(region.classList.contains('scroll-fade-x')).toBe(density === 'touch');
  expect(screen.getByRole('link', { name: url })).toHaveAttribute('href', url);
  expect(container.querySelector('[data-image-frame]')).toContainElement(screen.getByAltText('Garden'));
});
