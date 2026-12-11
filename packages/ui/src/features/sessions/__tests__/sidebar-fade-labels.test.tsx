/** Single-line labels in the session sidebar fade instead of ending in an ellipsis, and only when they overflow (todo #409). */
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => () => {} }));
vi.mock('@/components/ui/hint', () => ({ Hint: ({ children }: { children: ReactNode }) => <>{children}</> }));

import { SidebarProvider, SidebarMenu } from '@/components/ui/sidebar';
import { SessionGroupHeader } from '../SessionGroupHeader';
import { DraftSessionRow } from '../DraftSessionRow';
import { NoProjectLabel } from '../NoProjectLabel';
import { SidebarJumpSection } from '@/features/shared/SidebarJumpSection';
import { NewSessionRow } from '../SessionSidebar';

const LABELLED = [
  'sessions-group-header-Today',
  'sessions-draft-row',
  'sidebar-action-new-thread',
  'np',
  'sessions-section-jump',
];

afterEach(() => vi.restoreAllMocks());

it.each([
  ['fades', 200, true],
  ['leaves alone', 50, false],
])('%s labels %i px wide in 100', (_what, width, fades) => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
  render(
    <SidebarProvider>
      <SessionGroupHeader label="Today" />
      <SidebarMenu>
        <DraftSessionRow projectId="p1" projectName="P" selected={false} onSelect={() => {}} onDiscard={() => {}} />
      </SidebarMenu>
      <NewSessionRow />
      <NoProjectLabel data-testid="np" />
      <SidebarJumpSection label="A very long project name" testId="sessions-section" sticky="top-0">
        <div />
      </SidebarJumpSection>
    </SidebarProvider>,
  );
  for (const id of LABELLED) {
    const label = screen.getByTestId(id).querySelector('[data-slot="fade-label"]');
    expect(label, id).not.toBeNull();
    expect(label!.classList.contains('truncate-fade'), id).toBe(fades);
    expect(label, id).not.toHaveClass('truncate');
  }
});
