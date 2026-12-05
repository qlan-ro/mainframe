import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ToolBody } from '../ToolBody';

const opened = vi.fn();
vi.mock('../../../links/use-open-link', () => ({ useOpenLink: () => ({ open: opened, openIn: opened }) }));
afterEach(() => vi.clearAllMocks());

const part = (toolName: string, args: object, result: string) =>
  ({
    type: 'tool-call',
    toolCallId: 'call',
    toolName,
    args,
    argsText: '',
    result,
    status: { type: 'complete' },
  }) as ToolPart;

const show = (part: ToolPart) =>
  render(
    <TooltipProvider>
      <ToolBody part={part} status="success" />
    </TooltipProvider>,
  );

it('opens a fetched page where links open', () => {
  show(part('WebFetch', { url: 'https://example.com' }, 'A page'));
  fireEvent.click(within(screen.getByTestId('web-fetch-card-url')).getByRole('link'));
  expect(opened).toHaveBeenCalledWith('https://example.com');
});

it('lists a web search’s pages as hostname badges, each opening where links open', () => {
  const result = 'Links: [{"title":"Install Astro","url":"https://docs.astro.build/"}]\n\nUse create-astro.';
  show(part('WebSearch', { query: 'astro' }, result));
  const sources = screen.getByTestId('web-search-sources');
  const link = within(sources).getByRole('link', { name: 'Install Astro' });
  expect(link).toHaveAttribute('data-variant', 'secondary');
  expect(link).toHaveTextContent('docs.astro.build');
  fireEvent.click(link);
  expect(opened).toHaveBeenCalledWith('https://docs.astro.build/');
  expect(screen.getByTestId('web-fetch-card-summary')).toHaveTextContent('Use create-astro.');
  expect(screen.queryByText(/^Links:/)).toBeNull();
});

it('preserves the original fetched summary text', () => {
  show(part('WebFetch', { url: 'https://example.com' }, 'Read `rate_limits` first.'));
  const summary = screen.getByTestId('web-fetch-card-summary');
  expect(summary).toHaveTextContent('Read `rate_limits` first.');
});
