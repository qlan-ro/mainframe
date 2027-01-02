import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { draft as fixture, snapshot } from '../../published-artifacts/__tests__/fixtures';

const getArtifactDraftMock = vi.fn();
const markArtifactPublishedMock = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), dismissIfActive: vi.fn() }));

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
  const publish = (disabled = false) => (
    <PublishDraft
      access={access}
      source={source}
      draft={draft}
      disabled={disabled}
      onUpdate={onUpdate}
      onPublished={vi.fn()}
    />
  );
  const view = render(publish());
  return { onUpdate, ...view, edit: () => view.rerender(publish(true)) };
}

async function publishThenLoseLink(user: ReturnType<typeof userEvent.setup>) {
  const first = cloud();
  getArtifactDraftMock.mockResolvedValue(fixture);
  markArtifactPublishedMock.mockRejectedValueOnce(new Error('Daemon offline'));
  const view = renderPublish(fixture, first.access);
  await user.click(screen.getByTestId('draft-publish'));
  await screen.findByLabelText('Folder');
  await user.click(screen.getByTestId('published-submit'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Version 1 is published');
  return { ...first, ...view };
}

const edited = { ...fixture, revision: 2, files: [{ path: 'main.txt', contentBase64: btoa('Newer edit') }] };

it('keeps a version note through a click beside the dialog, and offers it again after Escape', async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  renderPublish(fixture);
  await user.click(screen.getByTestId('draft-publish'));
  await user.type(await screen.findByLabelText('Version note'), 'New prices');
  await user.click(document.body);
  expect(screen.getByLabelText('Version note')).toHaveValue('New prices');
  await user.keyboard('{Escape}');
  expect(screen.queryByLabelText('Version note')).not.toBeInTheDocument();
  const [notice, { action }] = toast.info.mock.calls[0]!;
  expect(notice).toBe(`${fixture.title} wasn’t published`);
  act(() => action.onClick());
  expect(screen.getByLabelText('Version note')).toHaveValue('New prices');
});

it('doesn’t publish from a reopened dialog while the draft has unsaved edits', async () => {
  const user = userEvent.setup();
  const { posts, access } = cloud();
  getArtifactDraftMock.mockResolvedValue(fixture);
  toast.info.mockClear();
  const { edit } = renderPublish(fixture, access);
  await user.click(screen.getByTestId('draft-publish'));
  await user.type(await screen.findByLabelText('Version note'), 'New prices');
  await user.keyboard('{Escape}');
  edit();
  act(() => toast.info.mock.calls[0]![1].action.onClick());
  await screen.findByLabelText('Folder');
  await user.click(screen.getByTestId('published-submit'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Save your edits before publishing');
  expect(posts).toHaveLength(0);
});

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
      publishedRevision: 1,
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
      publishedRevision: 1,
      base: landed,
    });
    expect(posts).toHaveLength(1);
    expect(reloaded.posts).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'Publish' })).toBeNull();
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
    expect(await screen.findByRole('heading', { name: 'Publish' })).toBeVisible();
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

/** Cloud as it treats request IDs: the same request again gets the version it made, other content under it is refused. */
function answeringCloud() {
  const made = new Map<string, { body: string; version: number }>();
  let lost: 'on the way there' | 'on the way back' | undefined;
  const answer = async (request: CloudRequest) => {
    if (request.path.endsWith('artifact-folders')) return { status: 200, body: { data: [] } };
    if (request.method === 'GET') return { status: 200, body: { data: snapshot(4) } };
    if (lost === 'on the way there') throw new Error('Connection lost');
    const { requestId } = request.body as { requestId: string };
    const body = JSON.stringify(request.body);
    const earlier = made.get(requestId);
    if (earlier && earlier.body !== body)
      return { status: 409, body: { code: 'request_id_reused', error: 'That request ID was already used.' } };
    if (!earlier) made.set(requestId, { body, version: made.size + 1 });
    if (lost) throw new Error('Connection lost');
    return { status: 201, body: { data: snapshot(1).version } };
  };
  const account = { profile: { id: 'person' }, signal: new AbortController().signal };
  return {
    access: (create = createCloudArtifactsApi) =>
      ({ account, project, issues: [], api: create(answer, project.id) }) as never,
    published: () => [...made.values()].map(({ body }) => (JSON.parse(body) as { bundle: ArtifactDraft }).bundle.files),
    lose: (where: typeof lost) => void (lost = where),
  };
}

describe('PublishDraft after an answer that never came', () => {
  const EARLIER = /An earlier publish of this draft may have gone through/;
  let shared: ReturnType<typeof answeringCloud>;
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    shared = answeringCloud();
  });

  async function loseAnswer(user: ReturnType<typeof userEvent.setup>, where: 'on the way there' | 'on the way back') {
    getArtifactDraftMock.mockResolvedValue(fixture);
    shared.lose(where);
    const view = renderPublish(fixture, shared.access());
    await user.click(screen.getByTestId('draft-publish'));
    await screen.findByLabelText('Folder');
    await user.type(screen.getByTestId('published-note'), 'Ready');
    await user.click(screen.getByTestId('published-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
    shared.lose(undefined);
    view.unmount();
  }
  /** Opens the review of `draft`, in the app as it is or in one that was started again. */
  async function review(user: ReturnType<typeof userEvent.setup>, draft: ArtifactDraft, restarted: boolean) {
    let [Publish, create] = [PublishDraft, createCloudArtifactsApi];
    if (restarted) {
      vi.resetModules();
      Publish = (await import('../PublishDraft')).PublishDraft;
      create = (await import('@qlan-ro/mainframe-client-core/api/cloud-artifacts')).createCloudArtifactsApi;
    }
    getArtifactDraftMock.mockResolvedValue(draft);
    markArtifactPublishedMock.mockResolvedValue({ ...draft, base: landed });
    const onUpdate = vi.fn();
    render(
      <Publish
        access={shared.access(create)}
        source={source}
        draft={draft}
        disabled={false}
        onUpdate={onUpdate}
        onPublished={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId('draft-publish'));
    await screen.findByLabelText('Folder');
    return onUpdate;
  }

  it.each([false, true])('repeats the same publish instead of adding one (restarted: %s)', async (restarted) => {
    const user = userEvent.setup();
    await loseAnswer(user, 'on the way back');
    const onUpdate = await review(user, fixture, restarted);
    expect(screen.getByTestId('published-note')).toHaveValue('Ready');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(shared.published()).toEqual([fixture.files]);
  });

  it('links a draft edited since to the version that did go through', async () => {
    const user = userEvent.setup();
    await loseAnswer(user, 'on the way back');
    const onUpdate = await review(user, edited, false);
    expect(screen.getByText(EARLIER)).toBeVisible();
    await user.click(screen.getByTestId('published-submit'));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ ...edited, base: landed }));
    expect(shared.published()).toEqual([fixture.files]);
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining('v1'),
      expect.objectContaining({ description: expect.stringContaining('Your newer edits stay in the draft') }),
    );
  });

  it('says an edited draft is already published when it can no longer tell which version that was', async () => {
    const user = userEvent.setup();
    await loseAnswer(user, 'on the way back');
    await review(user, edited, true);
    expect(screen.getByText(EARLIER)).toBeVisible();
    await user.click(screen.getByTestId('published-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('An earlier version of this draft is already published');
    expect(shared.published()).toEqual([fixture.files]);
    await user.click(screen.getByTestId('published-submit'));
    await waitFor(() => expect(shared.published()).toEqual([fixture.files, edited.files]));
  });

  it.each([false, true])(
    'publishes an edited draft once when the first never arrived (restarted: %s)',
    async (again) => {
      const user = userEvent.setup();
      await loseAnswer(user, 'on the way there');
      const onUpdate = await review(user, edited, again);
      await user.click(screen.getByTestId('published-submit'));
      await waitFor(() => expect(onUpdate).toHaveBeenCalled());
      expect(shared.published()).toEqual([edited.files]);
    },
  );
});
