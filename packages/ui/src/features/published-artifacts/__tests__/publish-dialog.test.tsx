import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import { PublishDialog } from '../PublishDialog';
import { draft, snapshot } from './fixtures';

const scope = {
  accountId: 'person',
  worker: 'worker-a',
  membershipId: 'member',
  projectId: 'project',
  draftId: draft.id,
};
beforeEach(() => localStorage.clear());

it('requires a separate overwrite decision for each newer version', async () => {
  const user = userEvent.setup();
  let current = 2;
  const posts: unknown[] = [];
  const api = createCloudArtifactsApi(async ({ method, path, body }) => {
    if (path.endsWith('artifact-folders')) return { status: 200, body: { data: [] } };
    if (method === 'GET') return { status: 200, body: { data: snapshot(current) } };
    posts.push(body);
    if (posts.length === 1) {
      current = 3;
      return { status: 409, body: { code: 'version_conflict', error: 'There is a newer version.' } };
    }
    return { status: 201, body: { data: snapshot(4).version } };
  }, 'project');
  const onPublished = vi.fn();
  render(
    <PublishDialog
      api={api}
      scope={scope}
      draft={draft}
      base={{ artifactId: 'shared', version: 1 }}
      onClose={vi.fn()}
      onPublished={onPublished}
    />,
  );
  expect(await screen.findByText('v2 was published after your draft started')).toBeVisible();
  expect(screen.getByText('Keep v2')).toBeVisible();
  expect(screen.getByText(/Published v2/)).toBeVisible();
  expect(posts).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Overwrite v2' }));
  expect(await screen.findByRole('button', { name: 'Overwrite v3' })).toBeEnabled();
  expect(posts).toEqual([expect.objectContaining({ expectedVersion: 2, overwrite: true })]);
  await user.click(screen.getByRole('button', { name: 'Overwrite v3' }));
  await waitFor(() => expect(onPublished).toHaveBeenCalledWith(snapshot(4).version, draft.revision));
  expect(posts[1]).toEqual(expect.objectContaining({ expectedVersion: 3, overwrite: true }));
});

it('retries the reviewed bundle, folder and request ID after a lost response and dialog reopen', async () => {
  const user = userEvent.setup();
  const posts: CloudRequest[] = [];
  const api = createCloudArtifactsApi(async (request) => {
    if (request.method === 'GET')
      return { status: 200, body: { data: [{ id: 'folder', projectId: 'project', name: 'Releases' }] } };
    posts.push(request);
    if (posts.length === 1) throw new Error('Connection lost');
    return { status: 201, body: { data: snapshot(1).version } };
  }, 'project');
  const onPublished = vi.fn();
  const element = <PublishDialog api={api} scope={scope} draft={draft} onClose={vi.fn()} onPublished={onPublished} />;
  const first = render(element);
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Destination' }), { key: 'Enter' });
  await user.click(await screen.findByRole('option', { name: /^(?!No folder)/ }));
  await user.type(screen.getByTestId('published-note'), 'Ready');
  await user.click(screen.getByRole('button', { name: /^Publish$/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
  first.unmount();
  render(element);
  await user.click(screen.getByRole('button', { name: 'Retry publication' }));
  await waitFor(() => expect(onPublished).toHaveBeenCalledWith(snapshot(1).version, draft.revision));
  expect(posts).toHaveLength(2);
  expect(posts[0]?.body).toEqual(
    expect.objectContaining({
      folderId: 'folder',
      expectedVersion: 0,
      note: 'Ready',
      bundle: {
        title: draft.title,
        entrypoint: draft.entrypoint,
        files: draft.files,
      },
      requestId: expect.any(String),
    }),
  );
  expect(posts[1]).toEqual(posts[0]);
});

it('stops when the worker draft changes during publication review', async () => {
  const user = userEvent.setup();
  const posts: CloudRequest[] = [];
  const api = createCloudArtifactsApi(async (request) => {
    if (request.method !== 'GET') posts.push(request);
    return { status: 200, body: { data: [] } };
  }, 'project');
  render(
    <PublishDialog
      api={api}
      scope={scope}
      draft={draft}
      onClose={vi.fn()}
      onPublished={vi.fn()}
      beforePublish={async () => {
        throw new Error('Review the changed draft.');
      }}
    />,
  );
  await screen.findByLabelText('Destination');
  await user.click(screen.getByTestId('published-submit'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the changed draft.');
  expect(posts).toHaveLength(0);
});
