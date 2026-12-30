import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Dialogs from '@/app/Dialogs';
import {
  createMockCloudApi,
  jamesMember,
  ownerProject,
  workspaceAnswer,
} from '@/features/cloud-team/__tests__/fixtures';
import { useCloudAccount } from '@/features/cloud/account';
import { claimNotes, releaseNotes } from '@/features/cloud/notes-owner';
import { CloudSync } from '@/features/cloud/workspace';
import { OpenArtifact } from '@/features/projects/page/open-artifact';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useOverlaysStore } from '@/store/overlays';
import { useProjectsStore } from '@/store/projects';

const { drafts, library } = vi.hoisted(() => ({ drafts: vi.fn(), library: vi.fn() }));
vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));
vi.mock('@/lib/api/artifacts', () => ({ listArtifactDrafts: drafts }));
vi.mock('@/lib/api/files', () => ({ searchFiles: async () => [{ name: 'checkout.pdf', path: 'docs/checkout.pdf' }] }));
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<object>()),
  request: async (_: string, url: string) => (url.endsWith('/bookmarks') ? [] : { hits: [], skipped: 0 }),
}));
vi.mock('@/lib/api/chats', () => ({ listChats: async () => [{ id: 'c', title: 'Checkout copy', projectId: 'desk' }] }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ projectId: 'desk' }) }));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: useProjectsStore((s) => s.projects) }),
}));
vi.mock('@/features/projects/bot-directory', () => ({
  useDirectoryEntries: () => new Map(),
  useOpenBot: () => vi.fn(),
}));
vi.mock('@/features/artifact-library/ArtifactLibraryDialog', () => ({
  ArtifactLibraryDialog: (props: object) => {
    library(props);
    return <div role="dialog" aria-label="Library" />;
  },
}));
vi.mock('@/features/sessions/TagPopoverHost', () => ({ TagPopoverHost: () => null }));
vi.mock('@/features/tour/use-first-run-tour', () => ({ useFirstRunTour: () => false }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<object>()),
  useAui: () => ({ threads: { switchToThread: vi.fn() } }),
}));

const published = { id: 'a', title: 'Checkout prototype', latestVersion: 1, archived: false };
beforeEach(async () => {
  drafts.mockResolvedValue([
    { id: 'd', title: 'Checkout texts', projectId: 'desk', updatedAt: '2026-01-01T09:00:00Z' },
    { id: 'e', title: 'Brand guide', projectId: 'desk', updatedAt: '2026-01-02T09:00:00Z' },
  ]);
  useProjectsStore.setState({ projects: [{ id: 'desk', name: 'Fieldnotes' }] as never });
  claimNotes(jamesMember.id);
  useCloudAccount.setState({
    account: {
      api: createMockCloudApi({ workspace: async () => workspaceAnswer({ projects: [ownerProject] }) }),
      profile: jamesMember,
      signal: new AbortController().signal,
      transport: async ({ path }) => ({
        status: 200,
        body: {
          data: path.endsWith('/artifacts')
            ? [{ ...published, projectId: ownerProject.id, publishedAt: '2026-01-03T09:00:00Z' }]
            : [],
        },
      }),
    },
  });
});
afterEach(() => {
  useCloudAccount.setState({ account: null });
  releaseNotes();
});

async function search(page?: React.ReactNode) {
  render(
    <DaemonPortProvider port={1}>
      <CloudSync />
      {page}
      <Dialogs port={1} />
    </DaemonPortProvider>,
  );
  act(() => useOverlaysStore.getState().setPaletteOpen(true));
  expect(screen.queryByText('Artifacts')).toBeNull();
  fireEvent.change(screen.getByTestId('search-palette-input'), { target: { value: 'checkout' } });
  await screen.findByTestId('search-palette-artifact-row-a');
  await screen.findByTestId('search-palette-file-row-docs/checkout.pdf');
}

it('lists shared and private artifacts by title between the sessions and the files', async () => {
  await search();
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((row) => row.textContent?.replace(/\d+\w+$/, ''))).toEqual([
      expect.stringContaining('Checkout copy'),
      'Checkout prototypeShared',
      'Checkout textsPrivate',
      'checkout.pdfdocs',
    ]),
  );
});

it.each([
  ['with no page that shows it', undefined],
  ['on a page that shows it itself', <OpenArtifact key="page" onChanged={() => {}} />],
])('opens the picked artifact once, %s', async (_, page) => {
  await search(page);
  fireEvent.click(screen.getByTestId('search-palette-artifact-row-d'));
  expect(await screen.findAllByRole('dialog', { name: 'Library' })).toHaveLength(1);
  expect(library.mock.lastCall?.[0]).toMatchObject({ projectId: 'desk', draftId: 'd' });
  expect(useOverlaysStore.getState().paletteOpen).toBe(false);
});
