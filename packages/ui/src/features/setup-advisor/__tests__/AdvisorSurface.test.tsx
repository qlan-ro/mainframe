/**
 * The advisor body over its real store: loading, retrying, and what a copy
 * mark survives. Props-only variants live in SetupAdvisorSheet.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import { seedAdapters } from '@/store/adapters';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('@/lib/api/setup-advisor');
const slots = vi.hoisted(() => ({ newThreadId: null as string | null }));
const openDraft = vi.hoisted(() => vi.fn());
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: { getState: () => slots } }),
}));
vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({ useOpenNewThreadDraft: () => openDraft }));
import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
const session = vi.hoisted(() => ({ projectId: null as string | null }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ adapterId: 'claude', projectId: session.projectId }),
}));
const PROJECTS = vi.hoisted(() => ['proj-a', 'proj-b'].map((id) => ({ id, name: id, path: `/${id}` })));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: PROJECTS }) }));

import { getAutomationRecommendations } from '@/lib/api/setup-advisor';
import { resetDaemonScopedStores } from '@/features/daemon/reset-daemon-scoped-stores';
import { AdvisorSurface } from '../AdvisorSurface';
import { useSetupAdvisor } from '../use-setup-advisor';
import { useSetupAdvisorStore } from '../use-setup-advisor-store';
import { deferred, makeRec, makeReport, type Deferred } from './fixtures';

const load = vi.mocked(getAutomationRecommendations);
const COMMAND = 'claude mcp add supabase npx @supabase/mcp-server\nclaude mcp list';
const REPORT_A = makeReport([makeRec({ id: 'supabase', command: COMMAND }), makeRec({ id: 'github' })]);
const REPORT_B = makeReport([makeRec({ id: 'supabase', title: 'Only in B' })]);
const FAILED = "Couldn't analyze this project.";

let writeText: ReturnType<typeof vi.fn>;

const scopeTo = (projectId: string) => useSetupAdvisor.setState({ projectId });
const copyButton = (id: string) => {
  const detail = screen.getByTestId('advisor-detail-' + id);
  if (detail.getAttribute('aria-expanded') === 'false') fireEvent.click(detail);
  return screen.getByTestId('automation-recommender-copy-' + id);
};
const flush = (work: () => unknown = () => {}) => act(async () => void work());

beforeEach(() => {
  vi.resetAllMocks();
  useSetupAdvisorStore.setState(useSetupAdvisorStore.getInitialState(), true);
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  scopeTo('proj-a');
});

afterEach(() => void vi.useRealTimers());

describe('AdvisorSurface — project', () => {
  it("analyzes the open session's project until another is picked, and asks when there is neither", async () => {
    load.mockResolvedValue(REPORT_A);
    useSetupAdvisor.setState({ projectId: null });
    session.projectId = null;
    const { rerender } = render(
      <TooltipProvider>
        <AdvisorSurface />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('advisor-surface-pick')).toBeVisible();
    expect(load).not.toHaveBeenCalled();

    session.projectId = 'proj-a';
    await flush(() =>
      rerender(
        <TooltipProvider>
          <AdvisorSurface />
        </TooltipProvider>,
      ),
    );
    await flush(() => scopeTo('proj-b'));
    expect(load.mock.calls).toEqual([['proj-a'], ['proj-b']]);
  });
});

describe('AdvisorSurface — load', () => {
  it('looks again on return to the window, and keeps the list while it does and when that fails', async () => {
    const again = deferred<SetupAdvisorReport>();
    load.mockResolvedValueOnce(REPORT_A).mockReturnValueOnce(again.promise);
    await flush(() => render(<AdvisorSurface />));
    fireEvent.focus(window);
    expect(screen.getByTestId('advisor-detail-supabase')).toBeVisible();
    const done = makeRec({ id: 'supabase', configuredAt: '.mcp.json' });
    await flush(() => again.resolve(makeReport([done])));
    expect(screen.getByText('Set up in .mcp.json')).toBeVisible();
    load.mockRejectedValueOnce(new Error('offline'));
    await flush(() => fireEvent.focus(window));
    expect(screen.getByText('Set up in .mcp.json')).toBeVisible();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('shows progress, then the failure, then the report once a retry succeeds', async () => {
    const first = deferred<SetupAdvisorReport>();
    load.mockReturnValueOnce(first.promise).mockResolvedValueOnce(REPORT_A);
    render(<AdvisorSurface />);

    expect(screen.getByTestId('automation-recommender-loading')).toHaveTextContent('Fingerprinting your project…');
    expect(screen.queryByText('No recommendations for this project yet.')).toBeNull();
    expect(screen.queryByText(/copied$/)).toBeNull();

    await flush(() => first.reject(new Error('Network request failed')));
    expect(screen.queryByTestId('automation-recommender-loading')).toBeNull();
    expect(screen.getByText(FAILED)).toBeVisible();
    expect(screen.getByText('Network request failed')).toBeVisible();

    await flush(() => fireEvent.click(screen.getByTestId('automation-recommender-retry')));
    expect(load.mock.calls).toEqual([['proj-a'], ['proj-a']]);
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.getByText('Title of supabase')).toBeVisible();
  });

  it.each([
    ['report', (slow: Deferred<SetupAdvisorReport>) => slow.resolve(REPORT_A)],
    ['failure', (slow: Deferred<SetupAdvisorReport>) => slow.reject(new Error('A failed'))],
  ])('ignores a late %s from the project left behind', async (_what, settle) => {
    const slowA = deferred<SetupAdvisorReport>();
    load.mockReturnValueOnce(slowA.promise).mockResolvedValueOnce(REPORT_B);
    render(<AdvisorSurface />);
    await flush(() => scopeTo('proj-b'));

    await flush(() => settle(slowA));

    expect(screen.getByText('Only in B')).toBeVisible();
    expect(useSetupAdvisorStore.getState()).toMatchObject({ reportProjectId: 'proj-b', error: null });
  });
});

describe('AdvisorSurface — copy', () => {
  it('copies the whole command and keeps marks per project, without counting a copy as setup', async () => {
    load.mockResolvedValueOnce(REPORT_A).mockResolvedValueOnce(REPORT_B);
    load.mockResolvedValueOnce(makeReport([makeRec({ id: 'supabase' }), makeRec({ id: 'linear' })]));
    render(<AdvisorSurface />);
    await flush();
    expect(screen.getByText('0 of 2 set up')).toBeVisible();

    fireEvent.click(copyButton('supabase'));
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(COMMAND);
    expect(copyButton('supabase').textContent?.trim()).toBe('Copied');
    expect(screen.getByText('0 of 2 set up')).toBeVisible();
    fireEvent.click(copyButton('github'));
    await flush();
    expect(screen.getByText('0 of 2 set up')).toBeVisible();

    act(() => scopeTo('proj-b'));
    expect(useSetupAdvisorStore.getState()).toMatchObject({ report: null, reportProjectId: null });
    await flush();
    expect(copyButton('supabase').textContent?.trim()).toBe('Copy');
    expect(screen.getByText('0 of 1 set up')).toBeVisible();

    await flush(() => scopeTo('proj-a'));
    expect(copyButton('supabase').textContent?.trim()).toBe('Copied');
    expect(screen.getByText('0 of 2 set up')).toBeVisible();
  });

  it('says a refused clipboard write failed, then offers Copy again without counting it', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    load.mockResolvedValue(REPORT_A);
    render(<AdvisorSurface />);
    await flush();
    vi.useFakeTimers();

    fireEvent.click(copyButton('supabase'));
    await flush();
    expect(copyButton('supabase')).toHaveTextContent('Copy failed');

    act(() => void vi.advanceTimersByTime(3000));
    expect(copyButton('supabase').textContent?.trim()).toBe('Copy');
    expect(screen.getByText('0 of 2 set up')).toBeVisible();
  });
});

describe('AdvisorSurface — daemon switch', () => {
  it("drops the previous daemon's report, error and copy marks", () => {
    const initial = useSetupAdvisorStore.getInitialState();
    useSetupAdvisorStore.setState({
      report: REPORT_A,
      reportProjectId: 'proj-a',
      error: 'stale error',
      copiedByProject: { 'proj-a': new Set(['supabase']) },
    });

    resetDaemonScopedStores();

    expect(useSetupAdvisorStore.getState()).toEqual(initial);
  });
});

it.each(['claude', 'codex'])(
  'keeps an existing draft and opens the setup message with installed %s only when free',
  async (adapterId) => {
    seedAdapters(
      ['claude', 'codex'].map((id) => ({
        id,
        name: id,
        installed: id === adapterId,
        description: '',
        models: [],
        capabilities: { planMode: true },
      })),
    );
    load.mockResolvedValue(REPORT_A);
    render(<AdvisorSurface />);
    await flush();
    fireEvent.click(screen.getByTestId('advisor-check-supabase'));
    slots.newThreadId = 'draft';
    handoffDraft('draft', { text: 'unfinished', attachments: [] });
    fireEvent.click(screen.getByTestId('advisor-setup'));
    expect(openDraft).not.toHaveBeenCalled();
    expect(takeStash('draft')?.text).toBe('unfinished');
    slots.newThreadId = null;
    fireEvent.click(screen.getByTestId('advisor-setup'));
    expect(openDraft).toHaveBeenCalledWith({
      projectId: 'proj-a',
      adapterId,
      prefill: expect.stringContaining(COMMAND),
    });
  },
);
