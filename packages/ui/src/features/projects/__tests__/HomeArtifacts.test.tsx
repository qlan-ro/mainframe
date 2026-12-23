import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCloudAccount, type Account } from '../../cloud/account';
import { CloudSync, bindLocalProject, refreshCloud } from '../../cloud/workspace';
import { createMockCloudApi, jamesMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { ProjectArtifacts } from '../ProjectArtifacts';

vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: async () =>
    ['Field notes', 'Trip report'].map((title) => ({ id: title, title, projectId: 'desk' })),
}));

afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null });
  localStorage.clear();
});

it('names private drafts beside a published artifact of the same title and drops the shared row after removal', async () => {
  const snapshot = { projects: [ownerProject], issues: [], invitations: [] };
  const workspace = vi.fn().mockResolvedValue(snapshot);
  const api = createMockCloudApi({ workspace });
  const published = {
    id: 'notes',
    projectId: ownerProject.id,
    title: 'Field notes',
    latestVersion: 4,
    archived: false,
  };
  const account: Account = {
    api,
    profile: jamesMember,
    signal: new AbortController().signal,
    transport: async ({ path }) => ({ status: 200, body: { data: path.endsWith('/artifacts') ? [published] : [] } }),
  };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'desk');
  render(
    <>
      <CloudSync />
      <ProjectArtifacts projectId="desk" />
    </>,
  );
  expect(await screen.findByRole('button', { name: /Field notes.*v4/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Private\s*Field notes$/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Private\s*Trip report$/ })).toBeVisible();
  workspace.mockResolvedValueOnce({ ...snapshot, projects: [] });
  await act(refreshCloud);
  expect(screen.queryByText('v4')).toBeNull();
  expect(screen.getByRole('button', { name: /^Private\s*Field notes$/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Private\s*Trip report$/ })).toBeVisible();
});
