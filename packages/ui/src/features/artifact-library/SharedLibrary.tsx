import { available } from './availability';
import { useCallback, useState } from 'react';
import {
  createCloudArtifactsApi,
  type CloudArtifactSnapshot,
  type CloudArtifactVersion,
  type CloudArtifactsApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getArtifactDraft, importArtifactDraft, type ArtifactDraft } from '@/lib/api/artifacts';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { PublishedLibrary, PublishDialog } from '../published-artifacts';
import { ReadState } from '../published-artifacts/Fields';
import { useRead } from '../published-artifacts/requests';
import { readReceipt, saveReceipt, type PublicationReceipt } from '../published-artifacts/publication-receipt';
import { errorMessage } from './draft-files';
import { linkPublication } from './publication-link';

const clients = new WeakMap<Account, Map<string, CloudArtifactsApi>>();

function client(account: Account, project: CloudProject) {
  const map = clients.get(account) ?? new Map<string, CloudArtifactsApi>();
  const api = map.get(project.membershipId) ?? createCloudArtifactsApi(account.transport, project.id);
  map.set(project.membershipId, api);
  clients.set(account, map);
  return api;
}

export function useLibraryAccess(projectId: string) {
  const work = useSharedWork(projectId);
  if (!work?.project || !work.snapshot) return null;
  const { account, project, snapshot } = work;
  const issues = snapshot.issues.filter((i) => i.projectId === project.id);
  return { account, project, issues, api: client(account, project) };
}

type Access = NonNullable<ReturnType<typeof useLibraryAccess>>;

function origin(project: CloudProject, artifactId: string, version: number) {
  return { cloudProjectId: project.id, membershipId: project.membershipId, artifactId, version };
}

type ShelfProps = {
  projectId: string;
  access: Access;
  onDraft: (draft: ArtifactDraft) => void;
  onChanged: () => void;
  initialVersion?: { artifactId: string; version?: number };
};

export function SharedLibrary({ projectId, access, onDraft, onChanged, initialVersion }: ShelfProps) {
  const { api, project, account, issues } = access;
  const worker = getActiveDaemon().id;
  const members = useRead(useCallback(() => account.api.members(project.id), [account, project.id]));
  if (!members.value)
    return (
      <div className="p-4">
        <ReadState {...members} />
      </div>
    );
  async function edit({ artifact, version }: CloudArtifactSnapshot) {
    const fresh = await api.version({ artifactId: artifact.id, version: version.version });
    account.signal.throwIfAborted();
    if (worker !== getActiveDaemon().id) throw new Error('Return to the original worker to edit this version.');
    const draft = await importArtifactDraft(projectId, {
      ...fresh.bundle,
      base: origin(project, artifact.id, artifact.latestVersion),
    });
    if (!account.signal.aborted && worker === getActiveDaemon().id) onDraft(draft);
  }
  return (
    <PublishedLibrary
      api={api}
      members={members.value}
      issues={issues}
      membershipId={project.membershipId}
      initialVersion={initialVersion}
      onDraft={edit}
      onChanged={onChanged}
    />
  );
}

type PublishProps = { access: Access; draft: ArtifactDraft; disabled: boolean; onUpdate: (d: ArtifactDraft) => void };

function usePublisher({ access, draft, onUpdate }: PublishProps) {
  const [review, setReview] = useState(false);
  const [linking, setLinking] = useState(false);
  const { account, project } = access;
  const worker = getActiveDaemon().id;
  const scope = {
    accountId: account.profile.id,
    worker,
    membershipId: project.membershipId,
    projectId: draft.projectId,
    draftId: draft.id,
  };
  async function check() {
    const latest = await getArtifactDraft(draft.projectId, draft.id);
    account.signal.throwIfAborted();
    if (
      worker !== getActiveDaemon().id ||
      latest.revision !== draft.revision ||
      latest.base?.artifactId !== draft.base?.artifactId ||
      latest.base?.version !== draft.base?.version ||
      !available(latest, access)
    )
      throw new Error('The draft changed. Reopen it to review the latest files.');
  }
  async function link(receipt: PublicationReceipt) {
    const updated = await linkPublication({ draft, scope, receipt, signal: account.signal });
    if (account.signal.aborted || worker !== getActiveDaemon().id) return false;
    onUpdate(updated);
    const newer = updated.revision !== receipt.revision;
    mfToast.success(`Published ${draft.title} · v${receipt.base.version}`, {
      description: newer ? 'Your newer edits stay in the draft. Publish them after a fresh review.' : undefined,
    });
    return true;
  }
  async function published({ artifactId, version }: CloudArtifactVersion) {
    const receipt = { base: origin(project, artifactId, version), revision: draft.revision };
    saveReceipt(scope, receipt);
    if (worker !== getActiveDaemon().id)
      throw new Error('Published. Return to the original worker to update your draft.');
    if (await link(receipt)) setReview(false);
  }
  async function open() {
    const receipt = readReceipt(scope);
    if (!receipt) return setReview(true);
    setLinking(true);
    try {
      await link(receipt);
    } catch (error) {
      mfToast.error('Could not link the published version', { description: errorMessage(error, 'Try again.') });
    } finally {
      setLinking(false);
    }
  }
  return { linking, review, setReview, open, check, published };
}

export function PublishDraft(props: PublishProps) {
  const { linking, review, setReview, open, check, published } = usePublisher(props);
  const {
    disabled,
    draft,
    access: { api },
  } = props;
  return (
    <>
      <Button size="sm" data-testid="draft-publish" disabled={disabled || linking} onClick={() => void open()}>
        Publish…
      </Button>
      {review && (
        <PublishDialog
          draft={draft}
          base={draft.base}
          api={api}
          beforePublish={check}
          onPublished={published}
          onClose={() => setReview(false)}
        />
      )}
    </>
  );
}
