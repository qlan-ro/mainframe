import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ToolBody } from '../ToolBody';

const opened = vi.fn();
vi.mock('../../../links/use-open-link', () => ({ useOpenLink: () => ({ open: opened, openIn: opened }) }));
afterEach(() => vi.clearAllMocks());

const show = (toolName: string, args: object, result: string) => {
  const part = {
    type: 'tool-call',
    toolCallId: 'call',
    toolName,
    args,
    argsText: '',
    result,
    status: { type: 'complete' },
  } as ToolPart;
  return render(
    <TooltipProvider>
      <ToolBody part={part} status="success" />
    </TooltipProvider>,
  );
};

it('shows a fetched page’s text as it came, and opens the page where links open', () => {
  show('WebFetch', { url: 'https://example.com' }, 'Read `rate_limits` first.');
  expect(screen.getByTestId('web-fetch-card-summary').textContent).toBe('Read `rate_limits` first.');
  fireEvent.click(within(screen.getByTestId('web-fetch-card-url')).getByRole('link'));
  expect(opened).toHaveBeenCalledWith('https://example.com');
});

it('lists each web page a search found once, as a badge that opens it, apart from what it says to the viewer', () => {
  const result = [
    'Web search results for query: "astro install"',
    '',
    'Links: [{"title":"Install Astro","url":"https://docs.astro.build/"},{"title":"","url":"https://www.npmjs.com/astro"}]',
    'Links: [{"title":"Again","url":"https://docs.astro.build/"},{"title":"x","url":"javascript:alert(1)"}]',
    '',
    'Use create-astro.',
    '',
    'REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.',
  ].join('\n');
  show('WebSearch', { query: 'astro' }, result);
  const links = within(screen.getByTestId('web-search-sources')).getAllByRole('link');
  expect(links.map((link) => [link.getAttribute('aria-label'), link.textContent, link.dataset.variant])).toEqual([
    ['Install Astro', 'docs.astro.build', 'secondary'],
    ['https://www.npmjs.com/astro', 'www.npmjs.com', 'secondary'],
  ]);
  expect(screen.getByTestId('web-fetch-card-summary').textContent).toBe('Use create-astro.');
  fireEvent.click(links[0]!);
  expect(opened).toHaveBeenCalledWith('https://docs.astro.build/');
});

it.each(['No links found.', 'Links: [oops]'])('leaves a search that lists no page as it is (%s)', (result) => {
  show('WebSearch', { query: 'astro' }, result);
  expect(screen.queryByTestId('web-search-sources')).toBeNull();
  expect(screen.getByTestId('web-fetch-card-summary').textContent).toBe(result);
});
