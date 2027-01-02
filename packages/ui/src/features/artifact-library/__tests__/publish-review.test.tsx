import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { draft } from '../../published-artifacts/__tests__/fixtures';
import { PublishDialog } from '../../published-artifacts/PublishDialog';

it('keeps the reviewed files and note when a newer revision arrives', async () => {
  const user = userEvent.setup();
  const api = createCloudArtifactsApi(async () => ({ status: 200, body: { data: [] } }), draft.projectId);
  const scope = {
    accountId: 'member',
    worker: 'worker',
    membershipId: 'member',
    projectId: draft.projectId,
    draftId: draft.id,
  };
  const dialog = (revision: number) => (
    <PublishDialog
      draft={{ ...draft, revision, files: [{ path: 'main.txt', contentBase64: btoa('Revision ' + revision) }] }}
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
});
