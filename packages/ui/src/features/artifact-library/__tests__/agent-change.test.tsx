import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { encodeTextToBase64 } from '../draft-files';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';

const worker = vi.hoisted(() => ({ draft: null as unknown, previous: null as unknown, decisions: [] as string[] }));
const stored = () => worker.draft as ArtifactDraft;

vi.mock('@/lib/api/artifacts', () => {
  const decide = (how: string, next: (draft: ArtifactDraft) => ArtifactDraft) =>
    vi.fn(async (_project: string, _id: string, { expectedRevision }: { expectedRevision: number }) => {
      if (expectedRevision !== stored().revision) throw Object.assign(new Error('stale'), { status: 409 });
      worker.decisions.push(how);
      worker.draft = { ...next(stored()), agentChange: undefined };
      return worker.draft;
    });
  return {
    listArtifactDrafts: vi.fn(async () => [makeSummary(stored())]),
    getArtifactDraft: vi.fn(async () => stored()),
    getPreviousArtifactDraft: vi.fn(async () => ({ revision: 1, files: worker.previous })),
    undoAgentChange: decide('undo', (draft) => ({
      ...draft,
      revision: draft.revision + 1,
      files: worker.previous as ArtifactDraft['files'],
    })),
    keepAgentChange: decide('keep', (draft) => draft),
  };
});
vi.mock('@/features/projects/placement/worker-client', async (original) => ({
  ...(await original<object>()),
  workerApi: async () => ({ chat: async () => ({ title: 'Launch copy' }) }),
}));

import { ArtifactLibrary } from '../ArtifactLibrary';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

const markdown = (path: string, text: string) => ({ path, contentBase64: encodeTextToBase64(text) });
const change = (editedSince: boolean) => ({
  chatId: 'chat-1',
  previousRevision: 1,
  changedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  editedSince,
});

function agentWrote(editedSince = false) {
  worker.draft = makeDraft({
    revision: 2,
    entrypoint: 'brief.md',
    files: [markdown('brief.md', 'Agent headline'), markdown('notes.md', 'Agent notes'), markdown('same.md', 'Same')],
    agentChange: change(editedSince),
  });
}

async function open() {
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId="draft-1" onClose={vi.fn()} onChanged={vi.fn()} />);
  await screen.findByTestId('artifact-title');
  return userEvent.setup();
}

beforeEach(() => {
  forgetWorkers(() => true);
  worker.decisions = [];
  worker.previous = [
    markdown('brief.md', 'My headline'),
    markdown('notes.md', 'My notes'),
    markdown('same.md', 'Same'),
  ];
});

it('says which chat changed the draft, compares each changed file and keeps the change', async () => {
  agentWrote();
  const user = await open();
  const notice = await screen.findByTestId('artifact-agent-change');
  await waitFor(() => expect(notice).toHaveTextContent('The agent in “Launch copy” changed this draft 5m ago.'));

  await user.click(screen.getByTestId('artifact-agent-compare'));
  const changes = await screen.findByTestId('artifact-draft-changes');
  expect(changes).toHaveTextContent(/My headline.*Agent headline/);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Changed files' }), { key: 'Enter' });
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Changed · brief.md', 'Changed · notes.md']);
  await user.click(screen.getByRole('option', { name: 'Changed · notes.md' }));
  expect(changes).toHaveTextContent(/My notes.*Agent notes/);

  await user.click(screen.getByTestId('artifact-agent-keep'));
  await waitFor(() => expect(screen.queryByTestId('artifact-agent-change')).not.toBeInTheDocument());
  expect(await screen.findByText('Agent headline')).toBeVisible();
  expect(worker.decisions).toEqual(['keep']);
  agentWrote();
  worker.draft = { ...stored(), revision: 3 };
  act(() => void window.dispatchEvent(new Event('focus')));
  await screen.findByTestId('artifact-agent-compare');
  expect(screen.getByTestId('artifact-library-markdown-preview')).toBeVisible();
});

it('undoes at once when only the agent wrote', async () => {
  agentWrote();
  const user = await open();
  await user.click(await screen.findByTestId('artifact-agent-undo'));
  expect(await screen.findByText('My headline')).toBeVisible();
  expect(screen.queryByTestId('artifact-agent-change')).not.toBeInTheDocument();
});

it('warns that undo drops a later edit, and undoes only after a second yes', async () => {
  agentWrote(true);
  const user = await open();
  expect(await screen.findByTestId('artifact-agent-change')).toHaveTextContent('Undo also drops your edit');
  await user.click(screen.getByTestId('artifact-agent-undo'));
  await user.click(await screen.findByTestId('artifact-agent-undo-both-cancel'));
  expect(worker.decisions).toEqual([]);
  await user.click(screen.getByTestId('artifact-agent-undo'));
  await user.click(await screen.findByTestId('artifact-agent-undo-both-confirm'));
  expect(await screen.findByText('My headline')).toBeVisible();
});

it('shows the newer draft instead of deciding on one that has changed again', async () => {
  agentWrote();
  const user = await open();
  await screen.findByTestId('artifact-agent-change');
  worker.draft = { ...stored(), revision: 3, files: [markdown('brief.md', 'Second headline')] };
  await user.click(screen.getByTestId('artifact-agent-undo'));
  expect(await screen.findByText('Second headline')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('This draft changed again');
  expect(worker.decisions).toEqual([]);
});

it.each([
  ['shows a change made while the draft is open', false],
  ['keeps unsaved text when an agent writes meanwhile', true],
])('%s', async (_name, typing) => {
  worker.draft = makeDraft({ entrypoint: 'brief.md', files: [markdown('brief.md', 'My headline')] });
  const user = await open();
  if (typing) {
    await user.click(screen.getByTestId('artifact-view-edit'));
    await user.type(screen.getByTestId('artifact-library-editor'), ' typed');
  }
  agentWrote();
  act(() => void window.dispatchEvent(new Event('focus')));

  const notice = await screen.findByTestId('artifact-agent-change');
  if (typing) {
    expect(notice).toHaveTextContent('Your unsaved text is kept');
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('My headline typed');
    expect(screen.queryByTestId('artifact-agent-undo')).not.toBeInTheDocument();
  } else {
    expect(await screen.findByText('Agent headline')).toBeVisible();
  }
});

it('counts all revisions that Undo removes', async () => {
  agentWrote();
  worker.draft = { ...stored(), revision: 3 };
  await open();
  expect(await screen.findByTestId('artifact-agent-change')).toHaveTextContent('Undo removes 2 changes');
});

it('returns to Changes after refreshing an undecided change', async () => {
  agentWrote();
  const user = await open();
  await user.click(await screen.findByTestId('artifact-agent-compare'));
  await screen.findByTestId('artifact-draft-changes');
  worker.draft = { ...stored(), revision: 3, files: [markdown('brief.md', 'New headline')] };
  act(() => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(screen.getByTestId('artifact-draft-changes')).toHaveTextContent('New headline'));
});
