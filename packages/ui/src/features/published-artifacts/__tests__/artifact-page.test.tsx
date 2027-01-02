import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  createCloudArtifactsApi,
  type CloudArtifactSnapshot,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { jamesMember, oliviaMember, sampleIssue } from '../../cloud-team/__tests__/fixtures';
import { ArtifactPage } from '../ArtifactPage';
import { PageOwner } from '../../artifact-library/tab-context';
import { previewWorker, saveOnClose } from '../../artifact-library/__tests__/preview-fixtures';
import { encodeTextToBase64 } from '../../artifact-library/draft-files';
import { Toaster } from '@/components/ui/sonner';
import { getHost } from '@/lib/host';
import { snapshot } from './fixtures';

const host = getHost();

const ME = jamesMember.membershipId;
const OTHER = oliviaMember.membershipId;

/** A Cloud that stores what it is sent, for the one version it holds. */
function cloud(stored: CloudArtifactSnapshot) {
  const writes: CloudRequest[] = [];
  const at = `/versions/${stored.version.version}`;
  const api = createCloudArtifactsApi(async (request) => {
    const { method, path } = request;
    if (method === 'GET') {
      if (path.endsWith('/versions')) return { status: 200, body: { data: [stored.version] } };
      return { status: 200, body: { data: structuredClone(stored) } };
    }
    writes.push(request);
    const body = (request.body ?? {}) as Record<string, string>;
    if (path.endsWith(`${at}/reviews`)) {
      const review = { ...stored.version, id: 'new', reviewerId: body.reviewerId!, note: body.note!, reviewedAt: null };
      stored.reviews.push({ ...review, authorId: ME });
    } else if (path.includes(`${at}/reviews/`)) {
      stored.reviews.forEach((review) => (review.reviewedAt = stored.version.createdAt));
    } else if (path.endsWith(`${at}/comments`)) {
      const comment = { ...stored.version, id: 'comment', body: body.body!, resolvedAt: null, resolvedBy: null };
      stored.comments.push({ ...comment, authorId: ME });
    } else if (path.includes(`${at}/comments/`)) {
      const open = path.endsWith('/reopen');
      const resolved = (at: string) => ({ resolvedAt: open ? null : at, resolvedBy: open ? null : ME });
      stored.comments.forEach((comment) => Object.assign(comment, resolved(comment.createdAt)));
    } else {
      stored.issueIds.push(body.issueId!);
    }
    return { status: 200, body: { data: {} } };
  }, 'project');
  return { api, writes };
}

function open(
  stored: CloudArtifactSnapshot,
  props: Partial<ComponentProps<typeof ArtifactPage>> = {},
  beside?: ReactNode,
) {
  const { api, writes } = cloud(stored);
  const onEdit = vi.fn(async () => {});
  const onVersion = vi.fn();
  render(
    <PageOwner value={{}}>
      <ArtifactPage
        api={api}
        previews={previewWorker().api}
        artifactId="shared"
        version={stored.version.version}
        issues={[sampleIssue]}
        folders={[]}
        members={[jamesMember, oliviaMember]}
        membershipId={ME}
        findingDraft={false}
        onVersion={onVersion}
        onDirtyChange={vi.fn()}
        onEdit={onEdit}
        onChanged={vi.fn()}
        onBack={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
      {beside}
    </PageOwner>,
  );
  return { user: userEvent.setup(), writes, onEdit, onVersion };
}

it('restores the archived old version on screen as a private draft', async () => {
  const v1 = snapshot(1, 2);
  v1.artifact.archived = true;
  const { user, onEdit, onVersion, writes } = open(v1);
  expect(await screen.findByText('You’re viewing v1. The latest is v2.')).toBeVisible();
  expect(screen.getByTestId('artifact-archived')).toBeVisible();
  expect(screen.queryByTestId('artifact-edit')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Restore as a draft' }));
  expect(onEdit).toHaveBeenCalledWith(v1.artifact, 1);
  await user.click(screen.getByRole('button', { name: 'Show latest' }));
  expect(onVersion).toHaveBeenCalledWith();
  expect(writes).toEqual([]);
});

it('says why a draft could not be started and lets the reader try again', async () => {
  const onEdit = vi
    .fn()
    .mockRejectedValueOnce(new Error('The active worker changed.'))
    .mockResolvedValueOnce(undefined);
  const { user } = open(snapshot(2), { onEdit });
  await user.click(await screen.findByRole('tab', { name: 'Edit' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The active worker changed.');
  await user.click(screen.getByRole('tab', { name: 'Edit' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it('shows the review banner to the reviewer only, until they mark it reviewed', async () => {
  const v2 = snapshot(2);
  const request = { ...v2.version, authorId: OTHER, note: 'Is the price clear?', reviewedAt: null };
  v2.reviews = [{ ...request, id: 'mine', reviewerId: ME }];
  const { user, writes } = open(v2);
  expect(await screen.findByTestId('artifact-review-banner')).toHaveTextContent(
    'Olivia asked you to review v2: Is the price clear?',
  );
  await user.click(screen.getByRole('button', { name: 'Mark reviewed' }));
  await waitFor(() => expect(screen.queryByTestId('artifact-review-banner')).not.toBeInTheDocument());
  expect(writes.map((w) => w.path)).toEqual([expect.stringContaining('/versions/2/reviews/mine')]);
});

it('shows no review banner for a request to someone else', async () => {
  const v2 = snapshot(2);
  v2.reviews = [{ ...v2.version, id: 'theirs', reviewerId: OTHER, note: '', reviewedAt: null }];
  open(v2);
  await screen.findByTestId('artifact-view-comments');
  expect(screen.queryByTestId('artifact-review-banner')).not.toBeInTheDocument();
});

it('shows a comment somebody wrote after the page was opened', async () => {
  const stored = snapshot(1, 1);
  const { user } = open(stored);
  await screen.findByTestId('artifact-view-comments');
  const late = { ...stored.version, id: 'late', authorId: OTHER, body: 'Add the address' };
  stored.comments.push({ ...late, resolvedAt: null, resolvedBy: null });
  await user.click(screen.getByTestId('artifact-view-comments'));
  expect(await screen.findByText('Add the address')).toBeVisible();
});

it('attaches a review request, a comment and an issue to the version on screen', async () => {
  const { user, writes } = open(snapshot(1, 2));
  await user.click(await screen.findByTestId('artifact-menu-shared'));
  await user.click(await screen.findByTestId('artifact-menu-shared-review'));
  await user.type(await screen.findByLabelText('Note'), 'Check the title');
  await user.click(screen.getByRole('button', { name: 'Request review' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  await user.click(screen.getByTestId('artifact-view-comments'));
  expect(await screen.findByText('Waiting')).toBeVisible();
  await user.type(screen.getByLabelText('Comment'), 'This version needs a title');
  await user.click(screen.getByRole('button', { name: 'Comment' }));
  expect(await screen.findByText('This version needs a title', { selector: 'p' })).toBeVisible();
  expect(screen.getByLabelText('Comment')).toHaveFocus();
  expect(screen.getByTestId('artifact-view-comments')).toHaveTextContent('1');

  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Task' }), { key: 'Enter' });
  await user.click(await screen.findByRole('option', { name: sampleIssue.title }));
  await user.click(screen.getByRole('button', { name: 'Link task' }));
  expect(await screen.findByText(sampleIssue.title, { selector: 'li' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Resolve' }));
  expect(await screen.findByText('Resolved by James')).toBeVisible();
  expect(screen.getByTestId('artifact-view-comments')).not.toHaveTextContent('1');
  await user.click(screen.getByRole('button', { name: 'Reopen' }));
  expect(await screen.findByRole('button', { name: 'Resolve' })).toBeVisible();
  expect(screen.getByTestId('artifact-view-comments')).toHaveTextContent('1');
  expect(writes).toHaveLength(5);
  for (const { path } of writes) expect(path).toContain('/artifacts/shared/versions/1/');
  expect(writes[0]!.body).toMatchObject({ reviewerId: OTHER, note: 'Check the title' });
});

it('keeps a review note through a click beside the form, and offers it again after Escape', async () => {
  const { user } = open(snapshot(1, 2), {}, <Toaster />);
  const beside = userEvent.setup({ pointerEventsCheck: 0 });
  const request = async () => {
    await user.click(await screen.findByTestId('artifact-menu-shared'));
    await user.click(await screen.findByTestId('artifact-menu-shared-review'));
    return screen.findByLabelText('Note');
  };
  await request();
  await beside.click(document.body);
  expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();

  await user.type(await request(), 'Check the title');
  await beside.click(document.body);
  expect(screen.getByLabelText('Note')).toHaveValue('Check the title');
  await user.keyboard('{Escape}');
  expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
  await beside.click(await screen.findByRole('button', { name: 'Reopen' }));
  expect(screen.getByLabelText('Note')).toHaveValue('Check the title');
});

it.each(['Source', 'Reload'])('keeps HTML still until run and saves before switching via %s', async (action) => {
  const v1 = snapshot(1);
  const file = { path: 'index.html', contentBase64: btoa('<h1>Hi</h1><script>document.title = 1</script>') };
  v1.bundle = { title: 'Page', entrypoint: file.path, files: [file] };
  const worker = previewWorker();
  const target = { kind: 'published', id: 'shared', version: 1 } as const;
  await worker.api.setPreviewPermissions(target, { network: false, actions: false, savedData: true });
  const { user } = open(v1, { previews: worker.api, version: undefined });
  expect(await screen.findByTestId('artifact-library-html-iframe')).toHaveAttribute('sandbox', '');
  await user.click(screen.getByRole('button', { name: 'Interactive' }));
  expect(await screen.findByTestId('html-preview-frame')).toHaveAttribute('sandbox', 'allow-scripts');
  expect(screen.getByTestId('artifact-permissions')).toHaveTextContent('only for v1');
  expect(worker.opened).toEqual([{ target, path: 'index.html', bundled: true }]);
  saveOnClose(screen.getByTestId('html-preview-frame'), { last: 'notes' });
  if (action === 'Reload') {
    v1.artifact.title = 'Updated title';
    await user.click(screen.getByTestId('artifact-reload'));
    await screen.findByText('Updated title');
    expect(worker.saved).toEqual([]);
    Object.assign(v1, snapshot(2), { bundle: v1.bundle });
  }
  await user.click(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(screen.queryByTestId('html-preview-frame')).toBeNull());
  expect(worker.saved).toEqual([{ last: 'notes' }]);
  if (action === 'Source')
    expect(screen.getByTestId('artifact-library-text-preview')).toHaveTextContent('document.title');
});

it('saves the page on screen as one file with its pictures, styles and scripts inside', async () => {
  const save = vi.spyOn(host.fs, 'saveDownload').mockResolvedValue();
  const v1 = snapshot(1);
  v1.artifact.title = 'Load test: 500 users';
  const page =
    '<link rel="stylesheet" href="look/page.css"><img src="look/bars.png" srcset="look/big.png 2x"><img src="https://example.com/a.png"><script src="run.js"></script><p>Überblick</p>';
  v1.bundle = {
    title: 'Page',
    entrypoint: 'index.html',
    files: [
      { path: 'index.html', contentBase64: encodeTextToBase64(page) },
      { path: 'look/page.css', contentBase64: btoa('p { background: url("bars.png") }') },
      { path: 'look/bars.png', contentBase64: 'QkFSUw==' },
      { path: 'run.js', contentBase64: btoa('start()') },
    ],
  };
  const { user } = open(v1);
  await user.click(await screen.findByTestId('artifact-menu-shared'));
  await user.click(await screen.findByRole('menuitem', { name: 'Save to Downloads' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const [name, content] = save.mock.calls[0]!;
  expect(name).toBe('Load test- 500 users.html');
  const saved = new DOMParser().parseFromString(content, 'text/html');
  const [bars, remote] = saved.querySelectorAll('img');
  expect(bars!.outerHTML).toBe('<img src="data:image/png;base64,QkFSUw==">');
  expect(remote!.getAttribute('src')).toBe('https://example.com/a.png');
  const sheet = saved.querySelector('link')!.href.split('base64,')[1]!;
  expect(atob(sheet)).toBe('p { background: url(data:image/png;base64,QkFSUw==) }');
  expect(decodeURIComponent(saved.querySelector('script')!.src)).toContain('start()');
  expect(saved.querySelector('meta')!.getAttribute('charset')).toBe('utf-8');
  expect(saved.body.textContent).toContain('Überblick');
});

it('counts the comments on earlier versions and opens them there', async () => {
  const versions = [snapshot(1, 3), snapshot(2, 3), { ...snapshot(3), earlierComments: [{ version: 1, count: 2 }] }];
  versions[0]!.comments = ['Too long', 'Check the price'].map((body, i) => {
    return { ...versions[0]!.version, id: `c${i}`, body, authorId: OTHER, resolvedAt: null, resolvedBy: null };
  });
  const { api } = cloud(versions[2]!);
  const previews = previewWorker().api;
  function Host() {
    const [version, setVersion] = useState<number>();
    const latest = async () => versions[2]!;
    const fixed = useMemo(
      () => ({ ...api, latest, version: async ({ version: n }: { version: number }) => versions[n - 1]! }),
      [],
    );
    const nothing = vi.fn();
    return (
      <ArtifactPage
        api={fixed}
        previews={previews}
        artifactId="shared"
        version={version}
        issues={[]}
        folders={[]}
        members={[jamesMember, oliviaMember]}
        membershipId={ME}
        findingDraft={false}
        onVersion={setVersion}
        {...{ onEdit: nothing, onChanged: nothing, onDirtyChange: nothing, onBack: nothing, onClose: nothing }}
      />
    );
  }
  render(<Host />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: /^Comments/ }));
  expect(await screen.findByText('2 comments on earlier versions')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Open v1, 2 comments' }));
  expect(await screen.findByText('Check the price')).toBeVisible();
  expect(screen.queryByText(/on earlier versions/)).toBeNull();
});
