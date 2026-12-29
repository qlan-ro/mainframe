import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAuiState: () => undefined,
  useAui: () => ({ threadListItem: () => ({ initialize: vi.fn() }) }),
}));
vi.mock('@/lib/api/git', () => ({ getWorkingDiff: vi.fn() }));

type CmDiffEditorProps = ComponentProps<typeof import('../CmDiffEditor').CmDiffEditor>;
const diffProps: CmDiffEditorProps[] = [];
vi.mock('../CmDiffEditor', () => ({
  CmDiffEditor: (props: CmDiffEditorProps) => {
    diffProps.push(props);
    return <div data-testid="cm-diff-editor-mock" />;
  },
}));
vi.mock('@/features/workspace-tab/CommentsButton', () => ({ CommentsButton: () => null }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
vi.mock('../diff-nav', () => ({ nextChange: vi.fn(), prevChange: vi.fn() }));

import { getWorkingDiff } from '@/lib/api/git';
import { DiffTab } from '../DiffTab';

const mockGetWorkingDiff = vi.mocked(getWorkingDiff);

async function expectSides(original: string, modified: string) {
  await waitFor(() => {
    expect(diffProps[diffProps.length - 1]).toMatchObject({ original, modified });
  });
}

beforeEach(() => {
  diffProps.length = 0;
  vi.clearAllMocks();
});

describe('DiffTab', () => {
  it('fetches HEAD-vs-working for a path-only diff and renders it', async () => {
    mockGetWorkingDiff.mockResolvedValue({
      original: 'const x = 1;',
      modified: 'const x = 2;',
      diff: '',
      source: 'git',
    });
    render(<DiffTab path="src/index.ts" />);
    await expectSides('const x = 1;', 'const x = 2;');
    expect(mockGetWorkingDiff).toHaveBeenCalledWith(31415, 'proj-1', 'src/index.ts', { chatId: 'chat-1' });
    expect(screen.queryByText(/no uncommitted changes/)).toBeNull();
  });

  it('takes no edits, because a diff tab cannot save them', async () => {
    render(<DiffTab path="src/index.ts" original="before" modified="after" />);
    await expectSides('before', 'after');
    expect(diffProps[diffProps.length - 1]?.readOnly).toBe(true);
  });

  it('says why the changes could not be loaded, and tries again', async () => {
    mockGetWorkingDiff.mockRejectedValueOnce(new Error('network error'));
    render(<DiffTab path="src/clean.ts" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the changes · network error');
    expect(screen.queryByText(/no uncommitted changes/)).toBeNull();
    mockGetWorkingDiff.mockResolvedValue({ original: 'before', modified: 'after', diff: '', source: 'git' });
    fireEvent.click(screen.getByTestId('diff-tab-retry'));
    await expectSides('before', 'after');
  });

  it('shows that nothing changed when both sides are empty', async () => {
    mockGetWorkingDiff.mockResolvedValue({ original: '', modified: '', diff: '', source: 'git' });
    render(<DiffTab path="src/clean.ts" />);
    await screen.findByText(/no uncommitted changes/);
    expect(diffProps).toHaveLength(0);
  });

  it('renders pre-resolved sides without fetching and follows prop changes (stale-props bug)', async () => {
    const { rerender } = render(<DiffTab path="src/index.ts" original="v1-orig" modified="v1-mod" />);
    await expectSides('v1-orig', 'v1-mod');

    rerender(<DiffTab path="src/index.ts" original="v2-orig" modified="v2-mod" />);
    await expectSides('v2-orig', 'v2-mod');
    expect(mockGetWorkingDiff).not.toHaveBeenCalled();
  });
});
