import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { draft, snapshot } from '../../published-artifacts/__tests__/fixtures';
import { PublishDialog } from '../../published-artifacts/PublishDialog';

function publication() {
  const posts: unknown[] = [];
  const api = createCloudArtifactsApi(async ({ method, path, body }) => {
    if (path.endsWith('artifact-folders')) return { status: 200, body: { data: [] } };
    if (method === 'GET') return { status: 200, body: { data: snapshot(2) } };
    posts.push(body);
    if (posts.length === 1) throw new Error('Connection lost');
    return { status: 201, body: { data: snapshot(3).version } };
  }, draft.projectId);
  return { api, posts };
}

const scope = {
  accountId: 'member',
  worker: 'worker',
  membershipId: 'member',
  projectId: draft.projectId,
  draftId: draft.id,
};

it('keeps the reviewed files and note when a newer revision arrives', async () => {
  const user = userEvent.setup();
  const { api, posts } = publication();
  const dialog = (revision: number, version?: number) => (
    <PublishDialog
      draft={{ ...draft, revision, files: [{ path: 'main.txt', contentBase64: btoa('Revision ' + revision) }] }}
      base={version ? { artifactId: 'shared', version } : undefined}
      scope={scope}
      api={api}
      onPublished={vi.fn()}
      onClose={vi.fn()}
    />
  );
  const view = render(dialog(1));
  await screen.findByLabelText('Folder');
  await user.type(screen.getByTestId('published-note'), 'Ready');
  await user.click(screen.getByTestId('published-inspect-bundle'));
  view.rerender(dialog(2));
  expect(screen.getByTestId('published-submit')).toBeDisabled();
  expect(screen.getByText(/draft changed/i)).toBeVisible();
  expect(screen.getByTestId('published-note')).toHaveValue('Ready');
  expect(screen.getByText('Revision 1')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Review latest' }));
  expect(screen.getByTestId('published-note')).toHaveValue('Ready');
  expect(screen.getByText('Revision 2')).toBeVisible();
  await screen.findByLabelText('Folder');
  expect(screen.getByTestId('published-submit')).toBeEnabled();
  view.rerender(dialog(2, 2));
  expect(screen.getByTestId('published-submit')).toBeDisabled();
  await user.click(screen.getByTestId('published-review-latest'));
  await screen.findByText(/Folder · No folder/);
  expect(posts).toHaveLength(0);
  await user.click(screen.getByTestId('published-submit'));
  await screen.findByText('Connection lost');
  view.rerender(dialog(3, 2));
  expect(screen.queryByTestId('published-review-latest')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(posts[0]).toMatchObject({
    note: 'Ready',
    artifactId: 'shared',
    expectedVersion: 2,
    bundle: { files: [{ path: 'main.txt', contentBase64: btoa('Revision 2') }] },
  });
  expect(posts[1]).toEqual(posts[0]);
});
