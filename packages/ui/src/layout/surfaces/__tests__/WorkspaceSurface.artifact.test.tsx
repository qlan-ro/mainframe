import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, onTestFinished, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import '@/features/artifact-library/ArtifactTab';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { bindLocalProject, CloudSync } from '@/features/cloud/workspace';
import {
  createMockCloudApi,
  jamesMember,
  ownerProject,
  workspaceAnswer,
} from '@/features/cloud-team/__tests__/fixtures';
import { draft } from '@/features/published-artifacts/__tests__/fixtures';
import * as artifacts from '@/lib/api/artifacts';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { WorkspaceSurface } from '../WorkspaceSurface';

vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 4321 }));

function openSharedDraft() {
  const target = { projectId: draft.projectId, draftId: draft.id };
  const list = vi.spyOn(artifacts, 'listArtifactDrafts').mockResolvedValue([draft]);
  const get = vi.spyOn(artifacts, 'getArtifactDraft').mockResolvedValue(draft);
  const workspace = vi.fn().mockResolvedValue(workspaceAnswer({ projects: [ownerProject] }));
  const api = createMockCloudApi({ workspace });
  const transport = vi.fn<Account['transport']>(async () => ({ status: 200, body: { data: [] } }));
  const account = { api, profile: jamesMember, signal: new AbortController().signal, transport };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, draft.projectId);
  render(<CloudSync />);
  onTestFinished(() => {
    vi.useRealTimers();
    useCloudAccount.setState({ account: null });
    localStorage.clear();
    list.mockRestore();
    get.mockRestore();
  });
  const tabs: RunTab[] = [
    { id: 'notes', kind: 'artifact', title: 'Notes', artifact: target },
    { id: 'logs', kind: 'console', title: 'Logs' },
  ];
  const pane = { id: 'review', tabs, active: 'notes' };
  useLayoutStore.setState({ run: { panes: [pane], dir: 'v', flex: [1] } });
  return () => {
    const count = transport.mock.calls.length;
    transport.mockClear();
    return count;
  };
}

it('polls the shared artifact shelf only while the draft tab and pane are visible', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const requests = openSharedDraft();
  const { rerender } = render(<WorkspaceSurface visible={false} />, { wrapper: TooltipProvider });
  const edit = await screen.findByTestId('artifact-view-edit');
  const initial = requests();
  rerender(<WorkspaceSurface />);
  const opened = requests();
  await userEvent.click(edit);
  const editor = await screen.findByTestId('artifact-library-editor');
  fireEvent.change(editor, { target: { value: 'Unsaved text' } });
  const activate = (id: string) => act(() => useLayoutStore.getState().activateRunTab('review', id));
  const fiveMinutes = () => act(() => vi.advanceTimersByTimeAsync(300_000));
  await fiveMinutes();
  const active = requests();
  activate('logs');
  await fiveMinutes();
  const inactive = requests();
  fireEvent.focus(window);
  const focus = requests();
  activate('notes');
  const reactivated = requests();
  rerender(<WorkspaceSurface visible={false} />);
  await fiveMinutes();
  const hidden = requests();
  rerender(<WorkspaceSurface />);
  const shown = requests();
  const expected = { initial: 4, opened: 4, active: 80, inactive: 0, focus: 0, reactivated: 4, hidden: 0, shown: 4 };
  expect({ initial, opened, active, inactive, focus, reactivated, hidden, shown }).toEqual(expected);
  expect(screen.getByTestId('artifact-library-editor')).toBe(editor);
  expect(editor).toHaveValue('Unsaved text');
});
