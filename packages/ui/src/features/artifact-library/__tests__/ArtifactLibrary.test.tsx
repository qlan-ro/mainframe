import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createRef } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiRequestError } from '@/lib/api/http';
import { encodeTextToBase64 } from '../draft-files';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';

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
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));

vi.mock('@/lib/api/files', () => ({
  getFileTree: (...args: unknown[]) => getFileTreeMock(...args),
  searchFiles: (...args: unknown[]) => searchFilesMock(...args),
}));

import { ArtifactLibrary, type LibraryHandle } from '../ArtifactLibrary';

type User = ReturnType<typeof userEvent.setup>;

async function pickFile(user: User, path: string) {
  await user.click(screen.getByTestId('artifact-file'));
  await user.click(await screen.findByTestId(`artifact-file-${path}`));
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
    getArtifactDraftMock.mockResolvedValue(captured);

    render(<ArtifactLibrary projectId={PROJECT_ID} chatId="chat-42" onClose={vi.fn()} onChanged={onChanged} />);

    await screen.findByTestId('artifact-library-list-empty');
    await user.click(screen.getByTestId('artifact-library-open-capture'));

    await screen.findByTestId('artifact-library-capture-file-index.html');
    expect(screen.getByTestId('artifact-library-capture-title')).toHaveFocus();
    await user.type(screen.getByTestId('artifact-library-capture-title'), 'Captured bundle');
    await user.click(screen.getByTestId('artifact-library-capture-file-index.html'));
    await user.click(screen.getByTestId('artifact-library-capture-file-brief.md'));
    await user.click(screen.getByTestId('artifact-library-capture-entrypoint-brief.md'));

    await user.click(screen.getByTestId('artifact-library-capture-submit'));
    expect(await screen.findByTestId('artifact-library-capture-error')).toHaveTextContent('Draft exceeds 10 MiB');
    expect(onChanged).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('artifact-library-capture-submit'));
    await waitFor(() => expect(screen.getByTestId('artifact-title')).toHaveTextContent('Captured bundle'));

    expect(createArtifactDraftMock).toHaveBeenLastCalledWith(PROJECT_ID, {
      title: 'Captured bundle',
      entrypoint: 'brief.md',
      paths: ['index.html', 'brief.md'],
      chatId: 'chat-42',
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('asks before a filled form for a new draft goes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const library = createRef<LibraryHandle>();
    listArtifactDraftsMock.mockResolvedValue([]);
    getFileTreeMock.mockResolvedValue([{ name: 'brief.md', path: 'brief.md', type: 'file' }]);
    render(<ArtifactLibrary projectId={PROJECT_ID} handle={library} onClose={onClose} onChanged={vi.fn()} />);
    await user.click(await screen.findByTestId('artifact-library-open-capture'));
    const title = screen.getByTestId('artifact-library-capture-title');
    await user.type(title, 'Plan');
    act(() => library.current!.dismiss());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('This draft isn’t created yet. Discard it and continue?');
    await user.click(screen.getByTestId('artifact-library-dirty-stay'));
    expect(title).toHaveValue('Plan');

    await user.clear(title);
    await user.click(await screen.findByTestId('artifact-library-capture-file-brief.md'));
    act(() => library.current!.dismiss());
    await user.click(screen.getByTestId('artifact-library-dirty-discard'));
    expect(onClose).toHaveBeenCalledOnce();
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

    await pickFile(user, 'brief.md');
    expect(screen.getByTestId('artifact-library-markdown-preview')).toHaveTextContent('Launch Brief');

    await pickFile(user, 'logo.png');
    expect(screen.getByTestId('artifact-library-image-preview')).toBeInTheDocument();

    await pickFile(user, 'data.bin');
    expect(screen.getByTestId('artifact-library-binary-preview')).toHaveTextContent('Binary file');

    await user.click(screen.getByTestId('artifact-view-edit'));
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

    await user.click(await screen.findByTestId('artifact-view-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, '<h1>Updated</h1>');

    await pickFile(user, 'brief.md');
    const mdEditor = screen.getByTestId('artifact-library-editor');
    await user.clear(mdEditor);
    await user.type(mdEditor, '# Updated Brief');

    await user.click(screen.getByTestId('artifact-file'));
    expect(await screen.findByTestId('artifact-file-index.html')).toHaveTextContent('Unsaved');
    expect(screen.getByTestId('artifact-file-brief.md')).toHaveTextContent('Unsaved');
    expect(screen.getByTestId('artifact-file-logo.png')).not.toHaveTextContent('Unsaved');
    await user.keyboard('{Escape}');

    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-save')).toHaveTextContent('Saved'));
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

    await user.click(await screen.findByTestId('artifact-view-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, 'line 1{enter}my local edit{enter}');

    await user.click(screen.getByTestId('artifact-library-save'));

    expect(await screen.findByTestId('artifact-library-stale-banner')).toHaveTextContent('now at rev 2');
    expect(screen.getByTestId('artifact-library-stale-diff')).toHaveTextContent('server line');
    expect(screen.getByTestId('artifact-library-stale-diff')).toHaveTextContent('my local edit');
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('line 1\nmy local edit\n');

    await user.click(screen.getByTestId('artifact-library-stale-save-anyway'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-save')).toHaveTextContent('Saved'));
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

    await user.click(await screen.findByTestId('artifact-view-edit'));

    const editor = screen.getByTestId('artifact-library-editor');
    await user.clear(editor);
    await user.type(editor, 'unsaved attempt');

    await user.click(screen.getByTestId('artifact-library-save'));
    await screen.findByTestId('artifact-library-stale-banner');

    await user.click(screen.getByTestId('artifact-library-stale-discard'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-save')).toHaveTextContent('Saved'));
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('latest server text');
    expect(screen.queryByTestId('artifact-library-stale-banner')).not.toBeInTheDocument();
  });
});
