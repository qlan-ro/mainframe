import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { encodeTextToBase64 } from '../draft-files';

const listArtifactDraftsMock = vi.fn();
const createArtifactDraftMock = vi.fn();
const getArtifactDraftMock = vi.fn();
const editArtifactDraftMock = vi.fn();
const getFileTreeMock = vi.fn();
const searchFilesMock = vi.fn();

vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: (...args: unknown[]) => listArtifactDraftsMock(...args),
  createArtifactDraft: (...args: unknown[]) => createArtifactDraftMock(...args),
  getArtifactDraft: (...args: unknown[]) => getArtifactDraftMock(...args),
  editArtifactDraft: (...args: unknown[]) => editArtifactDraftMock(...args),
}));

vi.mock('@/lib/api/files', () => ({
  getFileTree: (...args: unknown[]) => getFileTreeMock(...args),
  searchFiles: (...args: unknown[]) => searchFilesMock(...args),
}));

import { ArtifactLibrary } from '../ArtifactLibrary';

const PROJECT_ID = 'proj-northwind';

function makeDraft(overrides: Partial<ArtifactDraft> = {}): ArtifactDraft {
  return {
    id: 'draft-1',
    projectId: PROJECT_ID,
    title: 'Launch brief',
    entrypoint: 'index.html',
    revision: 1,
    createdAt: '2026-12-19T01:00:00Z',
    updatedAt: '2026-12-19T01:05:00Z',
    files: [
      { path: 'index.html', contentBase64: encodeTextToBase64('<h1>Hello</h1><script>window.x=1</script>') },
      { path: 'brief.md', contentBase64: encodeTextToBase64('# Launch Brief\nInitial headline') },
      { path: 'logo.png', contentBase64: btoa('fake-png') },
      { path: 'data.bin', contentBase64: btoa('abc\0def') },
    ],
    ...overrides,
  };
}

function makeSummary(draft: ArtifactDraft): ArtifactDraftSummary {
  return {
    id: draft.id,
    projectId: draft.projectId,
    title: draft.title,
    entrypoint: draft.entrypoint,
    revision: draft.revision,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}

describe('ArtifactLibrary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads drafts without auto-capturing and recovers from list errors', async () => {
    const user = userEvent.setup();
    const draft = makeDraft();
    listArtifactDraftsMock
      .mockRejectedValueOnce(new Error('Daemon offline'))
      .mockResolvedValueOnce([makeSummary(draft)]);

    render(<ArtifactLibrary projectId={PROJECT_ID} onClose={vi.fn()} onChanged={vi.fn()} />);

    expect(await screen.findByTestId('artifact-library-list-error')).toHaveTextContent('Daemon offline');
    expect(createArtifactDraftMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('artifact-library-list-retry'));

    expect(await screen.findByTestId('artifact-library-draft-draft-1')).toHaveTextContent('Launch brief');
    expect(createArtifactDraftMock).not.toHaveBeenCalled();
  });

  it('captures worker files explicitly, surfaces errors, and opens the captured draft', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    const captured = makeDraft({ id: 'draft-new', title: 'Captured bundle', entrypoint: 'brief.md' });

    listArtifactDraftsMock.mockResolvedValue([]);
    getFileTreeMock.mockResolvedValue([
      { name: 'index.html', path: 'index.html', type: 'file' },
      { name: 'brief.md', path: 'brief.md', type: 'file' },
    ]);
    createArtifactDraftMock
      .mockRejectedValueOnce(new ApiRequestError('Draft exceeds 10 MiB', [], 413))
      .mockResolvedValueOnce(captured);

    render(<ArtifactLibrary projectId={PROJECT_ID} chatId="chat-42" onClose={vi.fn()} onChanged={onChanged} />);

    await screen.findByTestId('artifact-library-list-empty');
    await user.click(screen.getByTestId('artifact-library-open-capture'));

    await screen.findByTestId('artifact-library-capture-file-index.html');
    await user.type(screen.getByTestId('artifact-library-capture-title'), 'Captured bundle');
    await user.click(screen.getByTestId('artifact-library-capture-file-index.html'));
    await user.click(screen.getByTestId('artifact-library-capture-file-brief.md'));
    await user.click(screen.getByTestId('artifact-library-capture-entrypoint-brief.md'));

    await user.click(screen.getByTestId('artifact-library-capture-submit'));
    expect(await screen.findByTestId('artifact-library-capture-error')).toHaveTextContent('Draft exceeds 10 MiB');
    expect(onChanged).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('artifact-library-capture-submit'));
    await waitFor(() =>
      expect(screen.getByTestId('artifact-library-draft-title')).toHaveTextContent('Captured bundle'),
    );

    expect(createArtifactDraftMock).toHaveBeenLastCalledWith(PROJECT_ID, {
      title: 'Captured bundle',
      entrypoint: 'brief.md',
      paths: ['index.html', 'brief.md'],
      chatId: 'chat-42',
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('navigates bundle files, sandboxes HTML preview, and blocks binary text editing', async () => {
    const user = userEvent.setup();
    const draft = makeDraft();
    listArtifactDraftsMock.mockResolvedValue([makeSummary(draft)]);
    getArtifactDraftMock.mockResolvedValue(draft);

    render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);

    const iframe = await screen.findByTestId('artifact-library-html-iframe');
    expect(iframe).toHaveAttribute('sandbox', '');
    expect(iframe.getAttribute('srcdoc')).toContain("default-src 'none'");
    expect(iframe.getAttribute('srcdoc')).not.toContain('window.x');
    expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(iframe).toHaveAttribute('srcdoc', expect.stringContaining('<h1>Hello</h1>'));

    await user.click(screen.getByTestId('artifact-library-bundle-file-brief.md'));
    expect(screen.getByTestId('artifact-library-markdown-preview')).toHaveTextContent('Launch Brief');

    await user.click(screen.getByTestId('artifact-library-bundle-file-logo.png'));
    expect(screen.getByTestId('artifact-library-image-preview')).toBeInTheDocument();

    await user.click(screen.getByTestId('artifact-library-bundle-file-data.bin'));
    expect(screen.getByTestId('artifact-library-binary-preview')).toHaveTextContent('Binary file');

    await user.click(screen.getByTestId('artifact-library-tab-edit'));
    expect(screen.getByTestId('artifact-library-binary-edit-guard')).toHaveTextContent('Binary file is read-only');
    expect(screen.queryByTestId('artifact-library-editor')).not.toBeInTheDocument();
  });

  it('saves text edits across multiple bundle files and calls onChanged', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    const draft = makeDraft();
    const saved = makeDraft({
      revision: 2,
      files: [
        { path: 'index.html', contentBase64: encodeTextToBase64('<h1>Updated</h1>') },
        { path: 'brief.md', contentBase64: encodeTextToBase64('# Updated Brief') },
        { path: 'logo.png', contentBase64: btoa('fake-png') },
        { path: 'data.bin', contentBase64: btoa('abc\0def') },
      ],
    });
    listArtifactDraftsMock.mockResolvedValue([makeSummary(draft)]);
    getArtifactDraftMock.mockResolvedValue(draft);
    editArtifactDraftMock.mockResolvedValue(saved);

    render(
      <ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={onChanged} />,
    );

    await screen.findByTestId('artifact-library-detail-pane');
    await user.click(screen.getByTestId('artifact-library-tab-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, '<h1>Updated</h1>');

    await user.click(screen.getByTestId('artifact-library-bundle-file-brief.md'));
    const mdEditor = screen.getByTestId('artifact-library-editor');
    await user.clear(mdEditor);
    await user.type(mdEditor, '# Updated Brief');

    expect(screen.getByTestId('artifact-library-file-dirty-index.html')).toBeInTheDocument();
    expect(screen.getByTestId('artifact-library-file-dirty-brief.md')).toBeInTheDocument();

    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-draft-revision')).toHaveTextContent('rev 2'));
    expect(editArtifactDraftMock).toHaveBeenCalledWith(PROJECT_ID, draft.id, {
      expectedRevision: 1,
      files: [
        { path: 'index.html', contentBase64: encodeTextToBase64('<h1>Updated</h1>') },
        { path: 'brief.md', contentBase64: encodeTextToBase64('# Updated Brief') },
      ],
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('preserves unsaved edits on 409 stale revision, shows diff, and allows saving over latest', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    const rev1 = makeDraft({
      entrypoint: 'brief.md',
      revision: 1,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('line 1\nold line\n') }],
    });
    const rev2 = makeDraft({
      entrypoint: 'brief.md',
      revision: 2,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('line 1\nserver line\n') }],
    });
    const rev3 = makeDraft({
      entrypoint: 'brief.md',
      revision: 3,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('line 1\nmy local edit\n') }],
    });

    listArtifactDraftsMock.mockResolvedValue([makeSummary(rev1)]);
    getArtifactDraftMock.mockResolvedValueOnce(rev1).mockResolvedValueOnce(rev2);
    editArtifactDraftMock
      .mockRejectedValueOnce(new ApiRequestError('This draft changed.', [], 409, 'stale_draft_revision'))
      .mockResolvedValueOnce(rev3);

    render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={rev1.id} onClose={vi.fn()} onChanged={onChanged} />);

    await screen.findByTestId('artifact-library-detail-pane');
    await user.click(screen.getByTestId('artifact-library-tab-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, 'line 1{enter}my local edit{enter}');

    await user.click(screen.getByTestId('artifact-library-save'));

    expect(await screen.findByTestId('artifact-library-stale-banner')).toHaveTextContent('now at rev 2');
    expect(screen.getByTestId('artifact-library-stale-diff')).toHaveTextContent('server line');
    expect(screen.getByTestId('artifact-library-stale-diff')).toHaveTextContent('my local edit');
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('line 1\nmy local edit\n');

    await user.click(screen.getByTestId('artifact-library-stale-save-anyway'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-draft-revision')).toHaveTextContent('rev 3'));
    expect(screen.queryByTestId('artifact-library-stale-banner')).not.toBeInTheDocument();
    expect(editArtifactDraftMock).toHaveBeenLastCalledWith(PROJECT_ID, rev1.id, {
      expectedRevision: 2,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('line 1\nmy local edit\n') }],
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('allows discarding unsaved edits after a 409 stale conflict to load the latest revision', async () => {
    const user = userEvent.setup();
    const rev1 = makeDraft({
      entrypoint: 'brief.md',
      revision: 1,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('original') }],
    });
    const rev2 = makeDraft({
      entrypoint: 'brief.md',
      revision: 2,
      files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('latest server text') }],
    });

    listArtifactDraftsMock.mockResolvedValue([makeSummary(rev1)]);
    getArtifactDraftMock.mockResolvedValueOnce(rev1).mockResolvedValueOnce(rev2);
    editArtifactDraftMock.mockRejectedValueOnce(
      new ApiRequestError('This draft changed.', [], 409, 'stale_draft_revision'),
    );

    render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={rev1.id} onClose={vi.fn()} onChanged={vi.fn()} />);

    await screen.findByTestId('artifact-library-detail-pane');
    await user.click(screen.getByTestId('artifact-library-tab-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, 'unsaved attempt');

    await user.click(screen.getByTestId('artifact-library-save'));
    await screen.findByTestId('artifact-library-stale-banner');

    await user.click(screen.getByTestId('artifact-library-stale-discard'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-draft-revision')).toHaveTextContent('rev 2'));
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('latest server text');
    expect(screen.queryByTestId('artifact-library-stale-banner')).not.toBeInTheDocument();
  });
});
