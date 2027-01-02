import { beforeAll, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { encodeTextToBase64 } from '../draft-files';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';

const brief = (text: string) => [{ path: 'brief.md', contentBase64: encodeTextToBase64(text) }];
const draft = makeDraft({
  revision: 2,
  entrypoint: 'brief.md',
  files: brief('Agent headline'),
  agentChange: { chatId: 'chat-1', previousRevision: 1, changedAt: '2026-12-19T01:05:00Z', editedSince: false },
});
vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: async () => [makeSummary(draft)],
  getArtifactDraft: async () => draft,
  getPreviousArtifactDraft: async () => ({ revision: 1, files: brief('My headline') }),
}));
vi.mock('@/features/projects/placement/worker-client', async (original) => ({
  ...(await original<object>()),
  workerApi: async () => ({ chat: async () => ({ title: 'Launch copy' }) }),
}));

import { ArtifactLibraryDialog } from '../ArtifactLibraryDialog';

beforeAll(async () => {
  await import('../ArtifactLibrary');
});

it('closes the find bar of a compared file, not the dialog, on Escape', async () => {
  const close = vi.fn();
  render(<ArtifactLibraryDialog projectId={PROJECT_ID} draftId="draft-1" close={close} />);
  fireEvent.click(await screen.findByTestId('artifact-agent-compare'));
  await screen.findByTestId('artifact-draft-changes');
  const diff = document.querySelector<HTMLElement>('.cm-merge-b .cm-content')!;
  act(() => void openSearchPanel(EditorView.findFromDOM(diff)!));
  fireEvent.keyDown(document.querySelector('.cm-search input')!, { key: 'Escape', keyCode: 27 });
  expect(document.querySelector('.cm-search')).toBeNull();
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(diff, { key: 'Escape', keyCode: 27 });
  expect(close).toHaveBeenCalledOnce();
});
