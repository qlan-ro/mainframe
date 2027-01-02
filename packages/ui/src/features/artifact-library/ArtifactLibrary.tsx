/** A project's artifacts: the list, and one of them open over it. */
import { ArtifactTabContext, PageOwner, tabComments } from './tab-context';
import { markArtifactDirty, afterPageClose, type ArtifactLocation } from '@/store/artifact-tab';
import { type Ref, useContext, useLayoutEffect, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { closeFindBar } from '../editor/editor-tools';
import { ArtifactPage } from '../published-artifacts/ArtifactPage';
import { useShelf } from '../published-artifacts/use-shelf';
import { ArtifactBar } from './ArtifactBar';
import { CaptureDraftView } from './CaptureDraftView';
import type { DraftViewName } from './DraftEditorView';
import { DraftPage } from './DraftPage';
import { DirtyGuardBanner } from './DraftParts';
import type { DraftSource } from './draft-source';
import { dropKeptEdits } from './kept-edits';
import { LibraryList } from './LibraryList';
import { startDraft, useLibraryAccess, usePublishBlock, useWaitingForCloud } from './library-access';
import { draftOf } from './own-draft';
import { type DraftEntry, useDrafts } from './use-drafts';

/** What the dialog around the library asks of it. */
export interface LibraryHandle {
  dismiss: () => void;
  closeFindBar: typeof closeFindBar;
}

export interface ArtifactLibraryProps {
  projectId: string;
  visible?: boolean;
  chatId?: string;
  initialDraftId?: string;
  /** The worker holding that draft; the connected one when absent. */
  initialWorker?: string;
  initialVersion?: { artifactId: string; version?: number };
  handle?: Ref<LibraryHandle>;
  onClose: () => void;
  onChanged: () => void;
}

type Page =
  | { kind: 'draft'; source: DraftSource; draftId: string; title?: string; view?: DraftViewName }
  | { kind: 'shared'; artifactId: string; version?: number; view?: 'comments' | 'history' }
  | { kind: 'new' };

const LOSSES: Record<Page['kind'], string> = {
  shared: 'Your comment isn’t posted yet. Discard it and continue?',
  draft: 'You have unsaved edits. Discard them and continue?',
  new: 'This draft isn’t created yet. Discard it and continue?',
};

const places = new WeakMap<ArtifactLocation, Page>();

function useTabPage(page: Page | null, dirty: boolean) {
  const tab = useContext(ArtifactTabContext);
  useLayoutEffect(() => {
    if (!tab || !page) return;
    places.set(tab, page);
    if (!dirty || page.kind === 'new') return markArtifactDirty(tab);
    markArtifactDirty(tab, {
      kind: page.kind,
      discard: () => {
        if (page.kind === 'draft') dropKeptEdits(page.source, page.draftId);
        places.delete(tab);
        tabComments.delete(tab);
      },
    });
  }, [tab, page, dirty]);
  return tab;
}

type Drafts = ReturnType<typeof useDrafts>;

function firstPage(props: ArtifactLibraryProps, { sources }: Drafts): Page | null {
  const { initialVersion, initialDraftId, initialWorker } = props;
  if (initialVersion) return { kind: 'shared', ...initialVersion };
  if (!initialDraftId) return null;
  const source = sources.find((s) => s.workerId === initialWorker) ?? sources[0]!;
  return { kind: 'draft', source, draftId: initialDraftId };
}

/** Leaving unsaved edits or an unsent comment waits for the person's answer. */
function usePages(props: ArtifactLibraryProps, drafts: Drafts) {
  const target = useContext(ArtifactTabContext);
  const [page, setPage] = useState(() => (target && places.get(target)) ?? firstPage(props, drafts));
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ to: Page | null | 'close' }>();
  const tab = useTabPage(page, dirty);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    if (!page && opener.current instanceof HTMLElement) opener.current.focus();
  }, [page]);
  const [owner] = useState(() => target ?? {});
  function go(to: Page | null | 'close') {
    afterPageClose(owner, () => move(to));
  }
  function move(to: Page | null | 'close') {
    if (tab) tabComments.delete(tab);
    setLeaving(undefined);
    setDirty(false);
    if (to === 'close' || (tab && !to)) {
      if (tab) markArtifactDirty(tab);
      return props.onClose();
    }
    if (!page) opener.current = document.activeElement;
    setPage(to);
  }
  return {
    page,
    owner,
    tab,
    go,
    setDirty,
    asking: dirty && leaving !== undefined,
    request: (to: Page | null | 'close') => (dirty ? setLeaving({ to }) : go(to)),
    stay: () => setLeaving(undefined),
    leave: () => {
      if (!leaving) return;
      if (page?.kind === 'draft') dropKeptEdits(page.source, page.draftId);
      go(leaving.to);
    },
  };
}

function useLibrary(props: ArtifactLibraryProps) {
  const { projectId, onChanged } = props;
  const drafts = useDrafts(projectId);
  const { access, open } = useLibraryAccess(projectId);
  const publishBlock = usePublishBlock(projectId);
  const pages = usePages(props, drafts);
  const shelf = useShelf(pages.page ? open : access, props.visible);
  const changed = () => {
    drafts.reload();
    shelf.reload();
    onChanged();
  };
  const openNew = (draft: ArtifactDraft, view?: DraftViewName, show = pages.request) => {
    changed();
    show({ kind: 'draft', source: drafts.sources[0]!, draftId: draft.id, title: draft.title, view });
  };
  const openDraft = ({ source, draft }: DraftEntry, view?: DraftViewName) =>
    pages.request({ kind: 'draft', source, draftId: draft.id, title: draft.title, view });
  return { drafts, access, open, publishBlock, shelf, pages, changed, openNew, openDraft };
}

type Library = ReturnType<typeof useLibrary>;

function SharedPage({
  library,
  page,
  projectId,
}: {
  library: Library;
  page: Page & { kind: 'shared' };
  projectId: string;
}) {
  const { open: access, shelf, drafts, pages } = library;
  const waiting = useWaitingForCloud(projectId);
  const { artifactId, version } = page;
  const mine = draftOf(artifactId, drafts.drafts);
  const nav = { onBack: () => pages.request(null), onClose: () => pages.request('close') };
  const target = pages.tab;
  if (
    !access ||
    (target &&
      'artifactId' in target &&
      (target.membershipId !== access.project.membershipId || target.cloudProjectId !== access.project.id))
  )
    return (
      <>
        <ArtifactBar title="Artifact" {...nav} />
        <p role="status" className="p-4 text-sm text-muted-foreground">
          {waiting ?? 'Project access is required to open this artifact.'}
        </p>
      </>
    );
  async function edit(artifact: CloudArtifact, from: number) {
    if (from === artifact.latestVersion) {
      const current = draftOf(
        artifactId,
        drafts.drafts.filter(({ draft }) => draft.base?.version === from),
      );
      if (current) return library.openDraft(current, 'edit');
    }
    library.openNew(await startDraft(access!, projectId, artifact, from), 'edit');
  }
  return (
    <ArtifactPage
      key={JSON.stringify([access.project.membershipId, artifactId, version])}
      {...nav}
      api={access.api}
      previews={drafts.sources[0]!.previews}
      artifactId={artifactId}
      version={version}
      initialView={page.view}
      issues={access.issues}
      folders={shelf.value?.folders ?? []}
      members={shelf.members ?? []}
      membershipId={access.project.membershipId}
      draft={mine?.draft}
      onOpenDraft={mine ? () => library.openDraft(mine, 'edit') : undefined}
      findingDraft={drafts.finding}
      onVersion={(next) => pages.request({ kind: 'shared', artifactId, version: next })}
      onDirtyChange={pages.setDirty}
      onEdit={edit}
      onChanged={library.changed}
    />
  );
}

function OpenPage({ library, page, ...props }: ArtifactLibraryProps & { library: Library; page: Page }) {
  const { open, drafts, pages } = library;
  if (page.kind === 'shared') return <SharedPage library={library} page={page} projectId={props.projectId} />;
  if (page.kind === 'new')
    return (
      <CaptureDraftView
        projectId={props.projectId}
        chatId={props.chatId}
        onCaptured={(draft) => library.openNew(draft, undefined, pages.go)}
        onDirtyChange={pages.setDirty}
        onCancel={() => pages.go(null)}
      />
    );
  return (
    <DraftPage
      key={page.source.workerId + page.draftId}
      source={page.source}
      draftId={page.draftId}
      title={page.title}
      initialView={page.view}
      access={open}
      publishBlock={library.publishBlock}
      visible={drafts.visible}
      members={library.shelf.members ?? []}
      onVersion={(artifactId, version, view) => pages.request({ kind: 'shared', artifactId, version, view })}
      listed={
        drafts.drafts.find((d) => d.source.workerId === page.source.workerId && d.draft.id === page.draftId)?.draft
      }
      onDirtyChange={pages.setDirty}
      onChanged={library.changed}
      onPublished={({ artifactId, version }) => pages.go({ kind: 'shared', artifactId, version })}
      onDiscarded={() => {
        pages.go(null);
      }}
      onBack={() => pages.request(null)}
      onClose={() => pages.request('close')}
    />
  );
}

export function ArtifactLibrary(props: ArtifactLibraryProps) {
  const library = useLibrary(props);
  const { pages, access, shelf, drafts } = library;
  const { page } = pages;
  useImperativeHandle(props.handle, () => ({ dismiss: () => pages.request('close'), closeFindBar }));
  return (
    <section
      aria-label="Artifacts"
      data-testid="artifact-library"
      className="@container/artifact flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      {pages.asking && page && (
        <DirtyGuardBanner onConfirm={pages.leave} onCancel={pages.stay}>
          {LOSSES[page.kind]}
        </DirtyGuardBanner>
      )}
      {/* Kept mounted so going back finds the same search and scroll position. */}
      {!pages.tab && (
        <div hidden={page !== null} className="flex min-h-0 flex-1 flex-col">
          <LibraryList
            projectId={props.projectId}
            access={access}
            shelf={shelf}
            drafts={drafts}
            onOpenDraft={library.openDraft}
            onOpenShared={(artifactId, version) => pages.request({ kind: 'shared', artifactId, version })}
            onNewDraft={() => pages.request({ kind: 'new' })}
            onChanged={library.changed}
            onClose={() => pages.request('close')}
          />
        </div>
      )}
      <PageOwner value={pages.owner}>{page && <OpenPage {...props} library={library} page={page} />}</PageOwner>
    </section>
  );
}
