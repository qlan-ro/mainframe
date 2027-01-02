import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { CloudArtifact, CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { importArtifactDraft, getArtifactDraft, listArtifactDrafts, markArtifactPublished } from '@/lib/api/artifacts';
import { useCloudAccount, type Account } from '../../cloud/account';
import { CloudSync, bindLocalProject, refreshCloud } from '../../cloud/workspace';
import {
  createMockCloudApi,
  jamesMember,
  oliviaMember,
  ownerProject,
  workspaceAnswer,
} from '../../cloud-team/__tests__/fixtures';
import { draft, snapshot } from '../../published-artifacts/__tests__/fixtures';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { ArtifactLibrary } from '../ArtifactLibrary';
import { ArtifactLibraryDialog } from '../ArtifactLibraryDialog';

vi.mock('@/lib/api/artifacts', () => ({
  getArtifactDraft: vi.fn(),
  listArtifactDrafts: vi.fn(),
  editArtifactDraft: vi.fn(),
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));

const artifact = (id: string, title: string, more: Partial<CloudArtifact> = {}): CloudArtifact => ({
  ...snapshot(2).artifact,
  id,
  title,
  projectId: ownerProject.id,
  authorId: oliviaMember.membershipId,
  ...more,
});

let artifacts: CloudArtifact[];
let reviews: object[];
let reachable: boolean;
let bundle: CloudArtifactSnapshot['bundle'] | undefined;

const read = (version: number) => {
  const stored = snapshot(version);
  return { ...stored, bundle: bundle ?? stored.bundle };
};

const transport: Account['transport'] = async ({ method, path, body }) => {
  if (!reachable) throw new TypeError('Couldn’t reach Mainframe Cloud.');
  const [, id] = /\/artifacts\/([^/?]+)$/.exec(path) ?? [];
  if (method === 'PATCH') {
    artifacts = artifacts.map((a) => (a.id === id ? { ...a, ...JSON.parse(JSON.stringify(body)) } : a));
    return { status: 200, body: { data: artifacts.find((a) => a.id === id) } };
  }
  if (method === 'POST') return { status: 201, body: { data: snapshot(1).version } };
  if (path.endsWith('artifact-folders')) return { status: 200, body: { data: [{ id: 'launch', name: 'Launch' }] } };
  if (path.includes('review')) return { status: 200, body: { data: reviews } };
  if (path.endsWith('/versions')) return { status: 200, body: { data: [snapshot(2).version, snapshot(1).version] } };
  if (id || /\/versions\/\d+$/.test(path))
    return { status: 200, body: { data: read(id ? 2 : Number(path.split('/').pop())) } };
  return { status: 200, body: { data: artifacts } };
};

function open() {
  const snapshotOf = { projects: [ownerProject], projectRevisions: {}, issues: [], invitations: [] };
  const api = createMockCloudApi({
    workspace: vi.fn().mockResolvedValue(snapshotOf),
    members: vi.fn().mockResolvedValue([jamesMember, oliviaMember]),
  });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'local');
  const close = vi.fn();
  render(
    <>
      <CloudSync />
      <ArtifactLibrary projectId="local" onClose={close} onChanged={vi.fn()} />
    </>,
  );
  return { user: userEvent.setup(), api, close };
}

beforeEach(() => {
  artifacts = [artifact('faq', 'Support FAQ'), artifact('brief', 'Launch brief', { folderId: 'launch' })];
  reviews = [];
  reachable = true;
  bundle = undefined;
  vi.mocked(listArtifactDrafts).mockResolvedValue([{ ...draft, projectId: 'local', title: 'Interview notes' }]);
});

afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null });
  localStorage.clear();
});

it('lists shared work by folder beside private drafts, and finds both by name', async () => {
  const { user } = open();
  const folder = await screen.findByRole('region', { name: 'Launch' });
  expect(within(folder).getByTestId('published-item-brief')).toHaveTextContent('Launch brief');
  expect(within(folder).queryByTestId('published-item-faq')).not.toBeInTheDocument();
  expect(screen.getByTestId('published-item-faq')).toHaveTextContent(/v2 · Olivia/);
  const mine = await screen.findByTestId('artifact-library-draft-draft');
  expect(mine).toHaveTextContent('Interview notes');
  expect(within(mine).getByLabelText('Private')).toBeInTheDocument();

  await user.type(screen.getByTestId('artifact-library-search'), 'interview');
  await waitFor(() => expect(screen.queryByTestId('published-item-brief')).not.toBeInTheDocument());
  expect(screen.getByTestId('artifact-library-draft-draft')).toBeVisible();
  await user.clear(screen.getByTestId('artifact-library-search'));
  await user.type(screen.getByTestId('artifact-library-search'), 'nothing like it');
  expect(await screen.findByText('No artifacts match “nothing like it”.')).toBeVisible();
});

it('puts a review waiting for this member first, and leaves out other members’ reviews', async () => {
  const review = { ...snapshot(1).version, artifactId: 'brief', note: '', reviewedAt: null };
  reviews = [
    { ...review, id: 'mine', authorId: oliviaMember.membershipId, reviewerId: jamesMember.membershipId },
    { ...review, id: 'theirs', authorId: jamesMember.membershipId, reviewerId: oliviaMember.membershipId },
  ];
  open();
  expect(await screen.findByTestId('published-inbox-mine')).toHaveTextContent(/Launch brief.*v1 · Olivia/);
  expect(screen.queryByTestId('published-inbox-theirs')).not.toBeInTheDocument();
});

it('renames, moves and archives from the row menu', async () => {
  const { user } = open();
  await user.click(await screen.findByTestId('artifact-menu-faq'));
  await user.click(await screen.findByTestId('artifact-menu-faq-rename'));
  const title = await screen.findByLabelText('Title');
  await user.clear(title);
  await user.type(title, 'Help pages');
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Folder' }), { key: 'Enter' });
  await user.click(await screen.findByRole('option', { name: 'Launch' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const folder = screen.getByRole('region', { name: 'Launch', hidden: true });
  await waitFor(() => expect(within(folder).getByTestId('published-item-faq')).toHaveTextContent('Help pages'));

  await user.click(screen.getByTestId('artifact-menu-faq'));
  await user.click(await screen.findByTestId('artifact-menu-faq-archive'));
  const archived = await screen.findByRole('region', { name: 'Archived' });
  expect(within(archived).getByTestId('published-item-faq')).toBeVisible();
});

it('shows a teammate’s publication when an open library regains focus', async () => {
  artifacts = [];
  open();
  await screen.findByTestId('artifact-library-draft-draft');
  await screen.findByRole('region', { name: 'Shared' });
  artifacts = [artifact('faq', 'Support FAQ')];
  fireEvent.focus(window);
  expect(await screen.findByTestId('published-item-faq')).toBeVisible();
});

it('shows the published version once a draft is published', async () => {
  const own = { ...draft, projectId: 'local', title: 'Interview notes' };
  vi.mocked(getArtifactDraft).mockResolvedValue(own);
  vi.mocked(markArtifactPublished).mockImplementation(async (_, __, { base }) => ({ ...own, base }));
  const { user } = open();
  await user.click(await screen.findByTestId('artifact-library-draft-draft'));
  await waitFor(() => expect(screen.getByTestId('draft-publish')).toBeEnabled());
  await user.click(screen.getByTestId('draft-publish'));
  await screen.findByLabelText('Folder');
  await user.click(screen.getByTestId('published-submit'));
  expect(await screen.findByText('Published v1')).toBeVisible();
  expect(screen.queryByTestId('draft-publish')).toBeNull();
});

const { id: cloudProjectId, membershipId } = ownerProject;
const base = { cloudProjectId, membershipId, artifactId: 'faq', version: 1 };
const own = { ...draft, projectId: 'local', title: 'Support FAQ', locallyCreated: true, base };

it('leads from the one row of a published artifact to its changed draft, and keeps other drafts of it', async () => {
  const changed = { ...own, id: 'changed', revision: 2, publishedRevision: 1, updatedAt: '2026-12-20T10:00:00Z' };
  vi.mocked(listArtifactDrafts).mockResolvedValue([{ ...own, id: 'older', publishedRevision: 1 }, changed]);
  vi.mocked(getArtifactDraft).mockResolvedValue(changed);
  const { user } = open();
  expect(await screen.findByTestId('artifact-library-draft-older')).toHaveTextContent('From v1');
  expect(await screen.findByText(/^v2 · Olivia.* · Draft changed · /)).toBeVisible();
  expect(screen.queryByTestId('artifact-library-draft-changed')).toBeNull();
  await user.click(screen.getByTestId('published-item-faq'));
  await user.click(await screen.findByTestId('artifact-versions'));
  await user.click(await screen.findByRole('menuitem', { name: 'Your changed draft' }));
  expect(await screen.findByTestId('draft-publish')).toBeInTheDocument();
  const editor = await screen.findByLabelText('Edit main.txt');
  await user.type(editor, ' edits');
  await user.click(screen.getByTestId('artifact-versions'));
  await user.click(await screen.findByTestId('artifact-version-1'));
  await user.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(editor).toHaveValue('Private draft edits');
  await user.click(screen.getByTestId('artifact-view-comments'));
  await user.click(screen.getByTestId('artifact-library-dirty-discard'));
  expect(await screen.findByLabelText('Comment')).toBeVisible();
  expect(screen.getByTestId('artifact-versions')).toHaveTextContent('v1');
});

it.each([
  ['This Mac', 'local', 1],
  ['a personal worker', 'ssh:studio', 1],
  ['a project worker, whose gateway serves no running page', 'workspace:build', 0],
])('offers to run a draft and a published page on %s', async (_, workerId, buttons) => {
  const before = getActiveDaemon();
  onTestFinished(() => setActiveDaemon(before));
  setActiveDaemon({ ...before, id: workerId });
  const files = [{ path: 'index.html', contentBase64: btoa('<button>Order</button>') }];
  bundle = { title: 'Order form', entrypoint: 'index.html', files };
  vi.mocked(getArtifactDraft).mockResolvedValue({ ...draft, ...bundle, projectId: 'local' });
  const { user } = open();
  for (const name of [/^Private ?Interview notes/, /^Support FAQ/]) {
    await user.click(await screen.findByRole('button', { name }));
    expect(await screen.findByTestId('artifact-library-html-iframe')).toBeVisible();
    expect(screen.queryAllByRole('button', { name: 'Interactive' })).toHaveLength(buttons);
    await user.click(screen.getByTestId('artifact-back'));
  }
});

it('says whose artifacts it shows and can be closed while it still loads', async () => {
  useProjectsStore.setState({ projects: [{ id: 'local', name: 'Northwind' } as never] });
  const close = vi.fn();
  render(<ArtifactLibraryDialog projectId="local" close={close} />);
  expect(screen.getByText('Loading artifacts…')).toBeVisible();
  expect(screen.getAllByRole('heading', { name: 'Artifacts · Northwind' })[0]).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('artifact-library-close'));
  expect(close).toHaveBeenCalledOnce();
  expect(await screen.findByTestId('artifact-library')).toHaveTextContent('Artifacts · Northwind');
  useProjectsStore.setState({ projects: [] });
});

it('says that published artifacts wait for Cloud while it can’t be reached', async () => {
  const { user, api } = open();
  await screen.findByTestId('published-item-faq');
  const outage = async (failed: boolean) => {
    if (failed) vi.mocked(api.workspace).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(refreshCloud);
  };
  const notice = 'Couldn’t reach Mainframe Cloud. Published artifacts are back when it answers.';
  await outage(true);
  expect(screen.getByText(notice)).toBeVisible();
  expect(screen.getByTestId('artifact-library-draft-draft')).toBeVisible();

  await outage(false);
  await user.click(await screen.findByRole('button', { name: /^Support FAQ/ }));
  await user.click(await screen.findByTestId('artifact-view-comments'));
  await user.type(screen.getByLabelText('Comment'), 'Mention the opening hours');
  reachable = false;
  await outage(true);
  await outage(true);
  expect(screen.getByTestId('artifact-cloud-away')).toHaveTextContent('Couldn’t reach Mainframe Cloud.');
  await user.click(screen.getByTestId('artifact-view-preview'));
  await user.click(screen.getByTestId('artifact-view-comments'));
  expect(screen.getByLabelText('Comment')).toHaveValue('Mention the opening hours');
  await user.click(screen.getByRole('button', { name: 'Comment' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reach');

  reachable = true;
  await outage(false);
  expect(screen.queryByTestId('artifact-cloud-away')).toBeNull();
  expect(screen.getByLabelText('Comment')).toHaveValue('Mention the opening hours');
  vi.mocked(api.workspace).mockResolvedValueOnce(workspaceAnswer());
  await act(refreshCloud);
  expect(screen.queryByLabelText('Comment')).toBeNull();
  expect(screen.queryByTestId('artifact-library-dirty-guard')).toBeNull();
});

it('asks before an unsent comment is lost, and not for one that was cleared', async () => {
  const { user, close } = open();
  await user.click(await screen.findByRole('button', { name: /^Support FAQ/ }));
  await user.click(await screen.findByTestId('artifact-view-comments'));
  await user.type(screen.getByLabelText('Comment'), 'Too long');
  const guard = () => screen.queryByTestId('artifact-library-dirty-guard');
  for (const leave of ['artifact-back', 'artifact-library-close']) {
    await user.click(screen.getAllByTestId(leave).pop()!);
    expect(guard()).toHaveTextContent('Your comment isn’t posted yet.');
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Comment')).toHaveValue('Too long');
  }
  await user.clear(screen.getByLabelText('Comment'));
  await user.click(screen.getAllByTestId('artifact-library-close').pop()!);
  expect(guard()).toBeNull();
  expect(close).toHaveBeenCalledOnce();
});

it.each(['changed', 'clean', 'both'])('edits the latest version with %s drafts', async (kind) => {
  const existing = kind === 'both';
  const previous = { ...own, updatedAt: '2026-12-22', publishedRevision: 1, revision: kind === 'clean' ? 1 : 2 };
  const latest = { ...own, ...snapshot(2).bundle, id: 'latest', base: { ...base, version: 2 } };
  const first = { ...latest, id: 'first', updatedAt: '2026-12-18' };
  vi.mocked(listArtifactDrafts).mockResolvedValue(existing ? [previous, first, latest] : [previous]);
  vi.mocked(importArtifactDraft).mockClear();
  vi.mocked(importArtifactDraft).mockResolvedValue(latest);
  vi.mocked(getArtifactDraft).mockImplementation(async (_, id) => (id === 'latest' ? latest : previous));
  const { user } = open();
  await user.click(await screen.findByTestId('published-item-faq'));
  const edit = await screen.findByTestId('artifact-view-edit');
  if (kind !== 'clean') expect(screen.getByRole('button', { name: 'Open v1 draft' })).toBeVisible();
  await user.click(edit);
  expect(await screen.findByLabelText('Edit main.txt')).toHaveValue('Published v2');
  if (existing) expect(importArtifactDraft).not.toHaveBeenCalled();
});
