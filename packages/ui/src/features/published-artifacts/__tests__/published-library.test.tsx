import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { PublishedLibrary } from '../PublishedLibrary';
import { snapshot } from './fixtures';

it('opens an archived fixed version and restores only that version as a private draft', async () => {
  const user = userEvent.setup();
  const v1 = snapshot(1, 2);
  v1.artifact.archived = true;
  const onDraft = vi.fn(async () => {});
  const transport = vi.fn(async () => ({ status: 200, body: { data: v1 } }));
  const api = createCloudArtifactsApi(transport, 'project');
  render(
    <PublishedLibrary
      api={api}
      members={[]}
      issues={[]}
      membershipId="member"
      initialVersion={{ artifactId: 'shared', version: 1 }}
      onDraft={onDraft}
      onChanged={vi.fn()}
    />,
  );
  expect(await screen.findByText('You’re viewing v1. The latest is v2.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Restore v1 as draft' }));
  expect(await screen.findByText('Private draft created')).toBeVisible();
  expect(onDraft).toHaveBeenCalledWith(v1);
  expect(transport.mock.calls).toEqual([[{ method: 'GET', path: '/v1/projects/project/artifacts/shared/versions/1' }]]);
});

it('attaches review requests, comments and issue links to the version the reader opened', async () => {
  const user = userEvent.setup();
  const v1 = snapshot(1, 2);
  const api = createCloudArtifactsApi(async ({ method, path, body }) => {
    if (method === 'GET') return { status: 200, body: { data: structuredClone(v1) } };
    expect(path).toContain('/artifacts/shared/versions/1/');
    if (path.endsWith('/reviews')) {
      v1.reviews = [
        {
          ...v1.version,
          id: 'review',
          reviewerId: (body as { reviewerId: string }).reviewerId,
          note: 'Check the title',
          reviewedAt: null,
        },
      ];
      return { status: 201, body: { data: v1.reviews[0] } };
    }
    if (path.endsWith('/comments')) {
      v1.comments = [
        {
          ...v1.version,
          id: 'comment',
          body: (body as { body: string }).body,
          resolvedAt: null,
          resolvedBy: null,
        },
      ];
      return { status: 201, body: { data: v1.comments[0] } };
    }
    v1.issueIds = [(body as { issueId: string }).issueId];
    return { status: 201, body: { data: { issueId: v1.issueIds[0] } } };
  }, 'project');
  render(
    <PublishedLibrary
      api={api}
      members={[
        { id: 'account', membershipId: 'reviewer', name: 'Olivia', email: 'olivia@example.test', role: 'member' },
      ]}
      issues={[
        {
          id: 'issue',
          projectId: 'project',
          revision: 1,
          title: 'Update docs',
          description: '',
          status: 'open',
          assigneeId: null,
          authorId: 'member',
          createdAt: v1.version.createdAt,
          updatedAt: v1.version.createdAt,
        },
      ]}
      membershipId="member"
      initialVersion={{ artifactId: 'shared', version: 1 }}
      onDraft={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole('button', { name: 'Activity' }));
  await user.selectOptions(screen.getByLabelText('Reviewer'), 'reviewer');
  await user.type(screen.getByLabelText('Review note'), 'Check the title');
  await user.click(screen.getByRole('button', { name: 'Request review' }));
  expect(await screen.findByText('Olivia · Review requested')).toBeVisible();
  await user.type(screen.getByLabelText('Comment'), 'This version needs a title');
  await user.click(screen.getByRole('button', { name: 'Add comment' }));
  expect(await screen.findByText('This version needs a title')).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Issue', { exact: true }), 'issue');
  await user.click(screen.getByRole('button', { name: 'Link issue' }));
  expect(await screen.findByText('Update docs', { selector: 'li' })).toBeVisible();
});
