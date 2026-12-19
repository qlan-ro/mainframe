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
import { getArtifactDraft, importArtifactDraft, markArtifactPublished, type ArtifactDraft } from '@/lib/api/artifacts';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { PublishedLibrary, PublishDialog } from '../published-artifacts';
import { ReadState } from '../published-artifacts/Fields';
import { useRead } from '../published-artifacts/requests';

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

export function PublishDraft({ access, draft, disabled, onUpdate }: PublishProps) {
  const [review, setReview] = useState(false);
  const { account, api, project } = access;
  const worker = getActiveDaemon().id;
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
  async function published({ artifactId, version }: CloudArtifactVersion) {
    if (worker !== getActiveDaemon().id)
      throw new Error('Published. Return to the original worker to update your draft.');
    try {
      const updated = await markArtifactPublished(draft.projectId, draft.id, {
        expectedRevision: draft.revision,
        base: origin(project, artifactId, version),
      });
      if (account.signal.aborted || worker !== getActiveDaemon().id) return;
      onUpdate(updated);
      setReview(false);
      mfToast.success(`Published ${draft.title} · v${version}`);
    } catch {
      throw new Error(`Version ${version} is published. Retry to link the draft on this worker.`);
    }
  }
  return (
    <>
      <Button size="sm" data-testid="draft-publish" disabled={disabled} onClick={() => setReview(true)}>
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
