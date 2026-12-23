import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { draft as fixture, snapshot } from '../../published-artifacts/__tests__/fixtures';

const getArtifactDraftMock = vi.fn();
const markArtifactPublishedMock = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/lib/api/artifacts', () => ({
  getArtifactDraft: (...args: unknown[]) => getArtifactDraftMock(...args),
  markArtifactPublished: (...args: unknown[]) => markArtifactPublishedMock(...args),
  importArtifactDraft: vi.fn(),
  editArtifactDraft: vi.fn(),
  listArtifactDrafts: vi.fn(),
}));
vi.mock('@/lib/daemon/active-daemon', async (original) => ({
  ...(await original<object>()),
  getActiveDaemon: () => ({ id: 'worker-a' }),
}));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

import { activeDraftSource } from '../draft-source';
import { PublishDraft } from '../PublishDraft';

const project = { id: 'cloud-project', membershipId: 'membership', name: 'Northwind', role: 'member' as const };
const landed = { cloudProjectId: project.id, membershipId: project.membershipId, artifactId: 'shared', version: 1 };

function cloud() {
  const posts: CloudRequest[] = [];
  const api = createCloudArtifactsApi(async (request) => {
    if (request.path.endsWith('artifact-folders')) return { status: 200, body: { data: [] } };
    if (request.method === 'GET') return { status: 200, body: { data: snapshot(4) } };
    posts.push(request);
    return { status: 201, body: { data: snapshot(1).version } };
  }, project.id);
  const account = {
    profile: { id: 'person', email: 'person@example.test', name: 'Person' },
    signal: new AbortController().signal,
  };
  return { posts, access: { account, project, issues: [], api } as never };
}

const source = activeDraftSource('worker-a', fixture.projectId);

function renderPublish(draft: ArtifactDraft, access = cloud().access) {
  const onUpdate = vi.fn();
  const view = render(
    <PublishDraft access={access} source={source} draft={draft} disabled={false} onUpdate={onUpdate} />,
  );
  return { onUpdate, ...view };
}

async function publishThenLoseLink(user: ReturnType<typeof userEvent.setup>) {
  const first = cloud();
  getArtifactDraftMock.mockResolvedValue(fixture);
  markArtifactPublishedMock.mockRejectedValueOnce(new Error('Daemon offline'));
  const view = renderPublish(fixture, first.access);
  await user.click(screen.getByTestId('draft-publish'));
  await screen.findByLabelText('Destination');
  await user.click(screen.getByTestId('published-submit'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Version 1 is published');
  return { ...first, ...view };
}

const edited = { ...fixture, revision: 2, files: [{ path: 'main.txt', contentBase64: btoa('Newer edit') }] };

describe('PublishDraft link recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('retries the link against the current revision without publishing again', async () => {
    const user = userEvent.setup();
    const { posts, onUpdate } = await publishThenLoseLink(user);
    expect(screen.getAllByText(/Version 1 is published/)).toHaveLength(1);
    getArtifactDraftMock.mockResolvedValue(edited);
    markArtifactPublishedMock.mockResolvedValueOnce({ ...edited, base: landed });

    await user.click(screen.getByTestId('published-submit'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ ...edited, base: landed }));
    expect(markArtifactPublishedMock).toHaveBeenLastCalledWith(fixture.projectId, fixture.id, {
      expectedRevision: 2,
      base: landed,
    });
    expect(posts).toHaveLength(1);
  });

  it('links the landed version after a reload instead of starting a second publication', async () => {
    const user = userEvent.setup();
    const { posts, unmount } = await publishThenLoseLink(user);
    unmount();
    getArtifactDraftMock.mockResolvedValue(edited);
    markArtifactPublishedMock.mockResolvedValueOnce({ ...edited, base: landed });
    const reloaded = cloud();
    const { onUpdate } = renderPublish(edited, reloaded.access);

    await user.click(screen.getByTestId('draft-publish'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ ...edited, base: landed }));
    expect(markArtifactPublishedMock).toHaveBeenLastCalledWith(fixture.projectId, fixture.id, {
      expectedRevision: 2,
      base: landed,
    });
    expect(posts).toHaveLength(1);
    expect(reloaded.posts).toHaveLength(0);
    expect(screen.queryByText('Review publication')).toBeNull();
    expect(toast.success).toHaveBeenCalled();
  });

  it('drops the receipt instead of replacing a base the draft moved to', async () => {
    const user = userEvent.setup();
    const { unmount } = await publishThenLoseLink(user);
    unmount();
    const elsewhere = { ...edited, base: { ...landed, artifactId: 'other', version: 4 } };
    getArtifactDraftMock.mockResolvedValue(elsewhere);
    renderPublish(elsewhere);

    await user.click(screen.getByTestId('draft-publish'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(markArtifactPublishedMock).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('draft-publish'));
    expect(await screen.findByText('Review publication')).toBeVisible();
  });

  it('keeps the receipt when the worker refuses the link as stale', async () => {
    const user = userEvent.setup();
    const { unmount } = await publishThenLoseLink(user);
    unmount();
    getArtifactDraftMock.mockResolvedValue(edited);
    markArtifactPublishedMock.mockRejectedValueOnce(
      new ApiRequestError('This draft changed.', [], 409, 'stale_draft_revision'),
    );
    const reloaded = cloud();
    const { onUpdate } = renderPublish(edited, reloaded.access);

    await user.click(screen.getByTestId('draft-publish'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    markArtifactPublishedMock.mockResolvedValueOnce({ ...edited, base: landed });
    await user.click(screen.getByTestId('draft-publish'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ ...edited, base: landed }));
    expect(reloaded.posts).toHaveLength(0);
  });
});
