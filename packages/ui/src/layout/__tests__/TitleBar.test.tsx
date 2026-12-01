/**
 * TitleBar — the 48px strip spanning the window, the ONE drag region, in normal
 * flow (nothing `fixed`), cut into segments whose separators stand on the column
 * edges below (W1). The columns report those edges; these tests report them by
 * hand, since jsdom has no layout.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useLayoutStore, type WorkspaceLayout } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { beginBootRestore, resetBootRestore, decideBootRestore } from '@/features/sessions/runtime/boot-restore';
import { useColumnEdges } from '../column-edges';

vi.mock('@/features/session-tabs/SessionTabs', () => ({ SessionTabs: () => <div data-testid="session-tabs-stub" /> }));
vi.mock('../surfaces/use-scoped-run', () => ({ useScopedRun: () => ({ run: null }) }));
vi.mock('../WorkspaceTabs', () => ({
  WorkspaceTabs: () => <button data-testid="workspace-add-stub">Add tab</button>,
}));

import { TitleBar } from '../TitleBar';

const place = (top: WorkspaceLayout['top']) => useLayoutStore.setState({ layout: { top, topFlex: {} } });

function renderBar(open = true) {
  return render(
    <SidebarProvider open={open} onOpenChange={() => {}}>
      <TooltipProvider>
        <TitleBar />
      </TooltipProvider>
    </SidebarProvider>,
  );
}

beforeEach(() => {
  resetBootRestore();
  place(['chat']);
  useColumnEdges.setState({ content: 316, workspace: null });
  useUiPrefs.setState({ sidebarView: 'chats' });
});

describe('TitleBar — drag region', () => {
  it('carries data-drag-region on the root, in normal flow', () => {
    renderBar();
    const bar = screen.getByTestId('title-bar');
    expect(bar).toHaveAttribute('data-drag-region');
    expect(bar.className).not.toContain('fixed');
  });
});

describe('TitleBar — sidebar segment', () => {
  it('ends on the measured sidebar edge, its separator covering the last pixel', () => {
    renderBar();
    const segment = screen.getByTestId('title-bar-sidebar-segment');
    expect(segment.style.width).toBe('316px');
    expect(segment.lastElementChild).toBe(screen.getByTestId('title-bar-separator-sidebar'));
    expect(screen.getByTestId('usage-capsule').style.width).toBe('100%');
    expect(screen.getByTestId('usage-capsule').parentElement).toHaveStyle({ paddingInline: '4px' });
  });

  it('lets the narrowest sidebar (208px, after the 56px rail) set the edge', () => {
    useColumnEdges.setState({ content: 264 });
    renderBar();
    const { width, minWidth } = screen.getByTestId('title-bar-sidebar-segment').style;
    expect(width).toBe('264px');
    expect(minWidth).toBe('');
  });

  it('follows the sidebar as it is resized', () => {
    renderBar();
    act(() => useColumnEdges.getState().report('content', 402));
    expect(screen.getByTestId('title-bar-sidebar-segment').style.width).toBe('402px');
  });

  it.each([true, false])('tracks an intermediate sidebar edge with open=%s', (open) => {
    useColumnEdges.setState({ content: 120 });
    renderBar(open);
    const segment = screen.getByTestId('title-bar-sidebar-segment');
    expect(segment.style.width).toBe('120px');
    expect(segment.style.minWidth).toBe('');
    expect(screen.getByTestId('usage-capsule').style.width).toBe('100%');

    act(() => useColumnEdges.getState().report('content', null));
    expect(screen.getByTestId('usage-capsule').style.width).toBe('224px');
  });

  it('hides the divider near the traffic lights during the sidebar transition', () => {
    renderBar();
    const divider = 'title-bar-separator-sidebar';
    for (const edge of [88, 80, 56]) {
      act(() => useColumnEdges.getState().report('content', edge));
      expect(screen.queryByTestId(divider)).toBeNull();
    }

    expect(screen.getByTestId('title-bar-sidebar-segment')).toHaveStyle({ width: '89px' });

    act(() => useColumnEdges.getState().report('content', 89));
    expect(screen.getByTestId(divider)).toBeInTheDocument();
  });

  it('follows the capsule while the sidebar is collapsed', () => {
    useColumnEdges.setState({ content: null });
    renderBar(false);
    const segment = screen.getByTestId('title-bar-sidebar-segment');
    expect(segment.style.width).toBe('');
    expect(screen.getByTestId('usage-capsule').style.width).toBe('224px');
    expect(screen.getByTestId('usage-capsule').parentElement).toHaveStyle({ paddingInline: '4px' });
    expect(screen.getByTestId('title-bar-separator-sidebar')).toBeInTheDocument();
  });

  it('has no separator outside Chats, where there are no tabs to set apart', () => {
    useUiPrefs.setState({ sidebarView: 'tasks' });
    renderBar();
    expect(screen.queryByTestId('title-bar-separator-sidebar')).toBeNull();
    expect(screen.queryByTestId('title-bar-trailing')).toBeNull();
    expect(screen.getByTestId('title-bar-sidebar-segment').style.width).toBe('316px');
  });
});

describe('TitleBar — workspace segment', () => {
  it('is absent while the workspace is closed', () => {
    renderBar();
    expect(screen.queryByTestId('title-bar-separator-workspace')).toBeNull();
    expect(screen.queryByTestId('title-bar-separator-actions')).toBeNull();
    expect(screen.queryByTestId('title-bar-workspace')).toBeNull();
  });

  it('starts on the measured workspace edge and is closed by the third separator', () => {
    place(['chat', 'workspace']);
    useColumnEdges.setState({ workspace: 879 });
    renderBar();

    const trailing = screen.getByTestId('title-bar-trailing');
    expect(trailing.style.width).toBe('calc(100% - 878px)');
    expect([...trailing.children].map((el) => el.getAttribute('data-testid'))).toEqual([
      'title-bar-separator-workspace',
      'title-bar-workspace',
      'title-bar-separator-actions',
      'title-bar-actions',
    ]);
  });

  it('keeps Files after the drag spacer, which can collapse at narrow widths', () => {
    place(['chat', 'workspace']);
    useColumnEdges.setState({ workspace: 879 });
    renderBar();

    const segment = screen.getByTestId('title-bar-workspace');
    const files = screen.getByRole('button', { name: 'Files' });
    expect(segment.lastElementChild).toBe(files);
    expect(files).toHaveClass('shrink-0');
    const spacer = screen.getByTestId('workspace-add-stub').nextElementSibling;
    expect(spacer?.nextElementSibling).toBe(files);
    expect(spacer).toHaveClass('flex-1', '@max-[23rem]/trailing:min-w-0');
    expect(spacer).not.toHaveAttribute('data-no-drag');

    fireEvent.click(files);
    expect(files).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(files);
    expect(files).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the tabs but stands on no edge while the workspace is alone', () => {
    place(['workspace']);
    renderBar();
    expect(screen.getByTestId('title-bar-workspace')).toBeInTheDocument();
    expect(screen.getByTestId('title-bar-trailing').style.width).toBe('');
  });
});

describe('TitleBar — surface toggles', () => {
  it('are two independent toggles, both pressed while both surfaces show', () => {
    place(['chat', 'workspace']);
    renderBar();
    expect(screen.getByRole('button', { name: 'Chat' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Workspace' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps focus on the toggle that opened the workspace', () => {
    renderBar();
    const toggle = screen.getByTestId('surface-rail-workspace');
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.getByTestId('title-bar-workspace')).toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('refuses to turn off the last lit surface, and says why', async () => {
    renderBar();
    const chat = screen.getByTestId('surface-rail-chat');
    expect(chat).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('surface-rail-workspace')).not.toHaveAttribute('aria-disabled');

    fireEvent.click(chat);
    expect(useLayoutStore.getState().layout.top).toEqual(['chat']);

    fireEvent.focus(chat);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Chat is the only surface left');
  });
});

describe('TitleBar — chat column', () => {
  it('renders the session tabs', () => {
    renderBar();
    expect(screen.getByTestId('title-bar-chat-column')).toContainElement(screen.getByTestId('session-tabs-stub'));
    expect(screen.queryByTestId('show-sidebar-button')).toBeNull();
  });

  it('leads with the show-sidebar button while the sidebar is collapsed', () => {
    useColumnEdges.setState({ content: null });
    renderBar(false);
    expect(screen.getByTestId('title-bar-chat-column')).toContainElement(screen.getByTestId('show-sidebar-button'));
  });
});

describe('TitleBar — boot restore hold', () => {
  it('keeps the session tabs and the trailing actions unpainted until the last chat is back', () => {
    beginBootRestore();
    renderBar();
    expect(screen.getByTestId('title-bar')).toHaveAttribute('data-boot-restoring');
    expect(screen.getByTestId('session-tabs-stub').parentElement).toHaveClass('contents');
    expect(screen.getByTestId('title-bar').className).toContain('[&_[data-boot-held]]:invisible');
    expect(screen.getByTestId('title-bar-trailing')).toHaveClass('invisible');
    // The frame itself stays: the capsule is drawn (empty until the quota is known).
    expect(screen.getByTestId('usage-capsule')).toBeInTheDocument();

    act(() => decideBootRestore(null));
    expect(screen.getByTestId('title-bar')).not.toHaveAttribute('data-boot-restoring');
    expect(screen.getByTestId('title-bar').className).not.toContain('invisible');
    expect(screen.getByTestId('title-bar-trailing')).not.toHaveClass('invisible');
  });
});
