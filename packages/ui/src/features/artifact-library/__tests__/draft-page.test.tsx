import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { editArtifactDraft, getArtifactDraft, listArtifactDrafts } from '@/lib/api/artifacts';
import { ArtifactLibrary } from '../ArtifactLibrary';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';

vi.mock('@/lib/api/artifacts', () => ({
  getArtifactDraft: vi.fn(),
  listArtifactDrafts: vi.fn(),
  editArtifactDraft: vi.fn(),
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));

it('asks before going back over unsaved edits, then returns to the same search', async () => {
  const user = userEvent.setup();
  const draft = makeDraft({ entrypoint: 'brief.md' });
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  render(<ArtifactLibrary projectId={PROJECT_ID} onClose={vi.fn()} onChanged={vi.fn()} />);

  await user.type(screen.getByTestId('artifact-library-search'), 'launch');
  await user.click(await screen.findByTestId('artifact-library-draft-draft-1'));
  await user.click(await screen.findByTestId('artifact-view-edit'));
  await user.type(screen.getByTestId('artifact-library-editor'), 'x');
  await user.click(screen.getByTestId('artifact-back'));
  await user.click(screen.getByTestId('artifact-library-dirty-stay'));
  expect(screen.getByTestId('artifact-library-editor')).toBeVisible();

  await user.click(screen.getByTestId('artifact-back'));
  await user.click(screen.getByTestId('artifact-library-dirty-discard'));
  expect(screen.queryByTestId('artifact-bar')).not.toBeInTheDocument();
  expect(screen.getByTestId('artifact-library-search')).toHaveValue('launch');
  expect(screen.getByTestId('artifact-library-draft-draft-1')).toHaveFocus();
});

it('runs an HTML page only after a request, with no network, and stops again when the draft changes', async () => {
  const user = userEvent.setup();
  const draft = makeDraft();
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  vi.mocked(editArtifactDraft).mockResolvedValue(makeDraft({ revision: 2 }));
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);

  expect(await screen.findByTestId('artifact-library-html-iframe')).toHaveAttribute('sandbox', '');
  await user.click(screen.getByRole('button', { name: 'Interactive' }));
  const running = screen.getByTestId('html-preview-frame');
  expect(running).toHaveAttribute('sandbox', 'allow-scripts');
  expect(running.getAttribute('src')).toMatch(/\/workspace\/host$/);

  await user.click(screen.getByTestId('artifact-view-edit'));
  await user.type(screen.getByTestId('artifact-library-editor'), 'x');
  await user.click(screen.getByTestId('artifact-library-save'));
  await waitFor(() => expect(screen.getByTestId('artifact-library-save')).toHaveTextContent('Saved'));
  await user.click(screen.getByTestId('artifact-view-preview'));
  expect(screen.queryByTestId('html-preview-frame')).not.toBeInTheDocument();
  expect(screen.getByTestId('artifact-library-html-iframe')).toBeInTheDocument();
});
