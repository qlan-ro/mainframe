import { useCallback, useState } from 'react';
import type {
  CloudArtifactsApi,
  CloudArtifactVersion,
  CloudPublication,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { bundleOf, readAttempt, sameRequest, sendAttempt, type Landed } from './publication-attempt';
import { useAction, useRead } from './requests';
import type { RecordScope } from './scoped-record';

export type PublishInput = {
  api: CloudArtifactsApi;
  draft: ArtifactDraft;
  /** Whose publish this is, to find an earlier one that was never answered. */
  scope: RecordScope;
  base?: { artifactId: string; version: number };
  onAccepted?: (version: CloudArtifactVersion, revision: number) => void;
  beforePublish?: () => Promise<void>;
  /** `revision` is the draft's that was published: an earlier one when that publish turns out to have gone through. */
  onPublished: (version: CloudArtifactVersion, revision: number) => void | Promise<void>;
};

function useDestination(api: CloudArtifactsApi, artifactId: string | undefined) {
  const [refresh, setRefresh] = useState(0);
  const read = useRead(
    useCallback(async () => {
      const [folders, latest] = await Promise.all([api.folders(), artifactId ? api.latest(artifactId) : undefined]);
      return { folders, latest, refresh };
    }, [api, artifactId, refresh]),
  );
  return { ...read, refresh: () => setRefresh((n) => n + 1) };
}

function buildRequest(
  bundle: CloudPublication['bundle'],
  folder: string,
  note: string,
  base: PublishInput['base'],
  expectedVersion: number,
  overwrite: boolean,
  requestId: string = crypto.randomUUID(),
): CloudPublication {
  const common = { confirmed: true as const, bundle, requestId, note: note.trim() };
  return base
    ? { ...common, artifactId: base.artifactId, expectedVersion, overwrite }
    : { ...common, expectedVersion: 0, folderId: folder || null };
}

/** The answer that never came for this draft: the same request to repeat, or the ID of one with older content. */
function useAttempt({ scope, draft, base }: PublishInput) {
  const [attempt] = useState(() => readAttempt(scope));
  const [pending, setPending] = useState(() => sameRequest(attempt, draft, base?.artifactId));
  const older = attempt && !pending && !base && !attempt.destination.artifactId ? attempt : undefined;
  const [unconfirmedId, setUnconfirmedId] = useState(older?.destination.requestId);
  return { attempt, pending, setPending, unconfirmedId, settle: () => setUnconfirmedId(undefined) };
}

export function usePublication(input: PublishInput) {
  const { api, scope, draft, base, beforePublish, onPublished } = input;
  const { attempt, pending, setPending, unconfirmedId, settle } = useAttempt(input);
  const [folder, setFolder] = useState(attempt?.destination.folderId ?? '');
  const [note, setNote] = useState(attempt?.destination.note ?? '');
  const [published, setPublished] = useState(false);
  const [landed, setLanded] = useState<Landed>();
  const action = useAction();
  const destination = useDestination(api, base?.artifactId);
  const { folders, latest } = destination.value ?? {};
  const archived = latest?.artifact.archived ?? false;
  const conflict = !pending && base && latest && base.version !== latest.version.version ? latest : undefined;
  const bundle = pending?.bundle ?? bundleOf(draft);

  async function finish(result: Landed) {
    if (!landed) input.onAccepted?.(result.version, result.revision);
    setLanded(result);
    await onPublished(result.version, result.revision);
    setPublished(true);
  }

  function publish() {
    if (published || (!pending && (!destination.value || archived))) return;
    void action.run(async () => {
      if (landed) return finish(landed);
      if (!pending) await beforePublish?.();
      const version = latest?.version.version ?? 0;
      const request = pending ?? buildRequest(bundle, folder, note, base, version, Boolean(conflict), unconfirmedId);
      setPending(request);
      const result = await sendAttempt(api, scope, draft.revision, request);
      if ('landed' in result) return finish(result.landed);
      setPending(undefined);
      settle();
      if (['version_conflict', 'artifact_archived'].includes(result.refusal.code)) return destination.refresh();
      throw result.refusal;
    });
  }

  return {
    action,
    archived,
    bundle,
    conflict,
    destination,
    folder,
    folders,
    landed,
    latest,
    note,
    pending,
    publish,
    published,
    setFolder,
    setNote,
    unconfirmed: unconfirmedId !== undefined && !pending,
  };
}
