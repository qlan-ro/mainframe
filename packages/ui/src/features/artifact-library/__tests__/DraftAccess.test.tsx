import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useCloudAccount, type Account } from '../../cloud/account';
import { CloudSync, bindLocalProject, refreshCloud } from '../../cloud/workspace';
import { createMockCloudApi, jamesMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { ArtifactLibrary } from '../ArtifactLibrary';
import { getArtifactDraft, listArtifactDrafts, type ArtifactDraft } from '@/lib/api/artifacts';

vi.mock('@/lib/api/artifacts', () => ({
  getArtifactDraft: vi.fn(),
  listArtifactDrafts: vi.fn(),
  editArtifactDraft: vi.fn(),
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));

const base = {
  cloudProjectId: ownerProject.id,
  membershipId: ownerProject.membershipId,
  artifactId: 'published',
  version: 1,
};
const imported: ArtifactDraft = {
  id: 'copy',
  projectId: 'local',
  title: 'Imported note',
  entrypoint: 'note.txt',
  revision: 1,
  files: [{ path: 'note.txt', contentBase64: btoa('Original') }],
  base,
  createdAt: '2026-12-19T00:00:00Z',
  updatedAt: '2026-12-19T00:00:00Z',
};
const original = { ...imported, id: 'source', locallyCreated: true, title: 'My original' };
const initial = { projects: [ownerProject], projectRevisions: {}, issues: [], invitations: [] };

function setup() {
  const workspace = vi.fn().mockResolvedValue(initial);
  const api = createMockCloudApi({ workspace });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'local');
  vi.mocked(getArtifactDraft).mockResolvedValue(imported);
  vi.mocked(listArtifactDrafts).mockResolvedValue([imported, original]);
  const close = vi.fn();
  render(
    <>
      <CloudSync />
      <ArtifactLibrary projectId="local" initialDraftId="copy" onClose={close} onChanged={vi.fn()} />
    </>,
  );
  return { workspace, close };
}

afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null });
  localStorage.clear();
  vi.clearAllMocks();
});

async function publishHint(text: string) {
  await userEvent.hover(screen.getByTestId('draft-publish'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
}

it.each([
  ['Sign in to publish', false],
  ['Invite people to this project to publish', true],
])('shows Publish greyed on a draft of a private project: %s', async (hint, signedIn) => {
  const api = createMockCloudApi({ workspace: vi.fn().mockResolvedValue({ ...initial, projects: [] }) });
  const signal = new AbortController().signal;
  if (signedIn) useCloudAccount.setState({ account: { api, profile: jamesMember, signal, transport: vi.fn() } });
  const mine = { ...imported, base: undefined };
  vi.mocked(getArtifactDraft).mockResolvedValue(mine);
  vi.mocked(listArtifactDrafts).mockResolvedValue([mine]);
  render(<ArtifactLibrary projectId="local" initialDraftId="copy" onClose={vi.fn()} onChanged={vi.fn()} />);
  expect(await screen.findByTestId('draft-publish')).toHaveAttribute('aria-disabled', 'true');
  await publishHint(hint);
});

it('keeps unsaved local edits through a temporary Cloud outage, with Publish greyed meanwhile', async () => {
  const { workspace } = setup();
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('artifact-view-edit'));
  const editor = () => screen.getByTestId('artifact-library-editor');
  fireEvent.change(editor(), { target: { value: 'Not saved yet' } });
  workspace.mockRejectedValueOnce(new TypeError('offline'));
  await act(refreshCloud);
  expect(screen.getByTestId('draft-publish')).toHaveAttribute('aria-disabled', 'true');
  expect(editor()).toHaveValue('Not saved yet');
  await publishHint('This shared project isn’t available right now');
  fireEvent.change(editor(), { target: { value: 'Edited offline' } });
  await act(refreshCloud);
  expect(editor()).toHaveValue('Edited offline');
  expect(screen.getByTestId('draft-publish')).toHaveAttribute('aria-disabled', 'true');
});

it('quarantines imported work on removal and keeps the local original only for the same account', async () => {
  const { workspace, close } = setup();
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('artifact-view-edit'));
  fireEvent.change(screen.getByTestId('artifact-library-editor'), { target: { value: 'My edit' } });
  workspace.mockResolvedValueOnce({ ...initial, projects: [] });
  await act(refreshCloud);
  expect(screen.queryByTestId('artifact-library-editor')).toBeNull();
  expect(screen.queryByTestId('artifact-library-draft-copy')).toBeNull();
  expect(screen.queryByTestId('artifact-library-dirty-guard')).toBeNull();
  await user.click(screen.getByTestId('artifact-back'));
  expect(screen.getByTestId('artifact-library-draft-source')).toBeVisible();
  expect(screen.queryByTestId('draft-publish')).toBeNull();
  act(() => useCloudAccount.setState({ account: null }));
  expect(screen.queryByTestId('artifact-library-draft-source')).toBeNull();
  await user.click(screen.getByTestId('artifact-library-close'));
  expect(close).toHaveBeenCalledOnce();
});
