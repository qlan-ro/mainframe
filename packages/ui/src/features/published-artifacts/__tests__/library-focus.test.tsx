import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { PublishedLibrary } from '../PublishedLibrary';
import { snapshot } from './fixtures';

it('shows a teammate’s publication when an open library regains focus', async () => {
  let published = false;
  const api = createCloudArtifactsApi(
    async ({ path }) => ({
      status: 200,
      body: { data: published && path.endsWith('/artifacts') ? [snapshot(1).artifact] : [] },
    }),
    'project',
  );
  render(
    <PublishedLibrary api={api} membershipId="reader" members={[]} issues={[]} onChanged={vi.fn()} onDraft={vi.fn()} />,
  );
  await screen.findByText('No artifacts have been published.');
  published = true;
  fireEvent.focus(window);
  expect(await screen.findByText('Release notes')).toBeVisible();
});
