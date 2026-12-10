import { TooltipProvider } from '@/components/ui/tooltip';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Link, RunSummary } from '@/lib/api/todos-github';

const LINK_FIXTURE: Link = {
  projectId: 'proj-abc',
  owner: 'qlan-ro',
  repo: 'mainframe',
  remoteName: 'origin',
  credentialLabel: 'github',
  lastSyncedAt: null,
};

const RUN_FIXTURE: RunSummary = {
  runId: 'run-1',
  finishedAt: '2026-07-31T14:22:00.000Z',
  pairsReconciled: 5,
  overwrites: 4,
  failure: null,
  reached: 5,
  total: 5,
};

const openDialog = vi.fn();
const sync = vi.fn();

let storeState: {
  link: Link | null;
  running: boolean;
  lastRun: RunSummary | null;
};

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ ...storeState, openDialog, sync }),
}));

const { GitHubSyncControl } = await import('../GitHubSyncControl');

beforeEach(() => {
  vi.clearAllMocks();
  storeState = { link: null, running: false, lastRun: null };
});

function renderControl() {
  render(
    <TooltipProvider>
      <GitHubSyncControl />
    </TooltipProvider>,
  );
}

async function openMenu() {
  renderControl();
  await userEvent.click(screen.getByTestId('tasks-github-pill'));
}

const disabled = (testId: string) => screen.getByTestId(testId).getAttribute('aria-disabled') === 'true';

describe('GitHubSyncControl', () => {
  it('unlinked: offers only the link button, which opens the link dialog', async () => {
    renderControl();
    expect(screen.queryByTestId('tasks-github-pill')).toBeNull();
    const button = screen.getByTestId('tasks-github-link');
    expect(button.textContent).toContain('Link GitHub repo');
    await userEvent.click(button);
    expect(openDialog).toHaveBeenCalledWith({ kind: 'link' });
  });

  it.each([
    ['before the first run', null, false, /never synced/],
    ['after a sync', new Date(Date.now() - 3 * 60 * 1000).toISOString(), false, /synced .+ ago/],
    ['during a run', null, true, /syncing…/],
  ])('linked pill names the repo and its state %s', (_name, lastSyncedAt, running, state) => {
    storeState = { link: { ...LINK_FIXTURE, lastSyncedAt }, running, lastRun: null };
    renderControl();
    const pill = screen.getByTestId('tasks-github-pill').textContent;
    expect(pill).toContain('qlan-ro/mainframe');
    expect(pill).toMatch(state);
  });

  it('menu lists its five items, with the report disabled until a run exists', async () => {
    storeState.link = LINK_FIXTURE;
    await openMenu();
    expect(screen.getByTestId('tasks-github-menu-sync').textContent).toContain('Sync now');
    expect(screen.getByTestId('tasks-github-menu-import').textContent).toContain('Import issues…');
    expect(screen.getByTestId('tasks-github-menu-report').textContent).toContain('Last sync report');
    expect(screen.getByTestId('tasks-github-menu-token').textContent).toContain('Update GitHub token…');
    expect(screen.getByTestId('tasks-github-menu-unlink').textContent).toContain('Unlink repo…');
    expect(disabled('tasks-github-menu-report')).toBe(true);
  });

  it('during a run disables Sync (AC35) but keeps the token repair and a finished report enabled', async () => {
    storeState = { link: LINK_FIXTURE, running: true, lastRun: RUN_FIXTURE };
    await openMenu();
    expect(disabled('tasks-github-menu-sync')).toBe(true);
    expect(disabled('tasks-github-menu-token')).toBe(false);
    expect(disabled('tasks-github-menu-report')).toBe(false);
  });

  it.each([
    ['sync', () => expect(sync).toHaveBeenCalledOnce()],
    ['token', () => expect(openDialog).toHaveBeenCalledWith({ kind: 'token' })],
    ['import', () => expect(openDialog).toHaveBeenCalledWith({ kind: 'import' })],
  ])('menu item %s triggers its action', async (item, assertCalled) => {
    storeState.link = LINK_FIXTURE;
    await openMenu();
    await userEvent.click(screen.getByTestId(`tasks-github-menu-${item}`));
    assertCalled();
  });
});
