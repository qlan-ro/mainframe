/** The session's detected pull requests. */
import { fireEvent, render, screen } from '@testing-library/react';
import type { DetectedPr } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ prs: [] as DetectedPr[] }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ threadListItem: { custom: { detectedPrs: session.prs } }, threads: { threadItems: [] } }),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { PullRequestsSection } from '../PullRequestsSection';

it('lists each with its repository and how it was found, opens it in the browser, and hides without any', () => {
  const pr = (number: number, source: DetectedPr['source']): DetectedPr => {
    return { url: `https://github.com/acme/repo/pull/${number}`, owner: 'acme', repo: 'repo', number, source };
  };
  session.prs = [pr(41, 'created'), pr(42, 'mentioned')];
  const host = new FakeHostBridge();
  const openExternal = vi.spyOn(host.shell, 'openExternal').mockResolvedValue(undefined);
  const section = () => (
    <TooltipProvider>
      <HostProvider host={host}>
        <PullRequestsSection />
      </HostProvider>
    </TooltipProvider>
  );
  const { container, rerender } = render(section());
  expect(screen.getByRole('heading')).toHaveTextContent(/^Pull requests$/);
  const rows = screen.getAllByRole('button');
  expect(rows.map((row) => row.textContent)).toEqual(['acme/repo#41created', 'acme/repo#42mentioned']);
  fireEvent.click(rows[1]!);
  expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://github.com/acme/repo/pull/42');

  session.prs = [];
  rerender(section());
  expect(container).toBeEmptyDOMElement();
});
