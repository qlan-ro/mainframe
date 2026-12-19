import { useCallback, useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type {
  CloudArtifactsApi,
  CloudArtifactVersion,
  CloudPublication,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { useAction, useRead } from './requests';

export type PublishInput = {
  api: CloudArtifactsApi;
  draft: ArtifactDraft;
  base?: { artifactId: string; version: number };
  beforePublish?: () => Promise<void>;
  onPublished: (version: CloudArtifactVersion) => void | Promise<void>;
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

const pendingByApi = new WeakMap<CloudArtifactsApi, Map<string, CloudPublication>>();

function rememberAttempt(api: CloudArtifactsApi, key: string, publication?: CloudPublication) {
  const attempts = pendingByApi.get(api) ?? new Map<string, CloudPublication>();
  if (publication) attempts.set(key, publication);
  else attempts.delete(key);
  pendingByApi.set(api, attempts);
}

function rejected(error: unknown) {
  return (
    error instanceof CloudError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

async function submit(api: CloudArtifactsApi, key: string, request: CloudPublication) {
  rememberAttempt(api, key, request);
  try {
    const version = await api.publish(request);
    return { version } as const;
  } catch (error) {
    if (!rejected(error)) throw error;
    rememberAttempt(api, key);
    return { error } as const;
  }
}

function buildRequest(
  bundle: CloudPublication['bundle'],
  folder: string,
  note: string,
  base: PublishInput['base'],
  expectedVersion: number,
  overwrite: boolean,
): CloudPublication {
  const common = { confirmed: true as const, bundle, requestId: crypto.randomUUID(), note: note.trim() };
  return base
    ? { ...common, artifactId: base.artifactId, expectedVersion, overwrite }
    : { ...common, expectedVersion: 0, folderId: folder || null };
}

export function usePublication({ api, draft, base, beforePublish, onPublished }: PublishInput, attemptKey: string) {
  const [pending, setPending] = useState(() => pendingByApi.get(api)?.get(attemptKey));
  const [folder, setFolder] = useState(pending?.folderId ?? '');
  const [note, setNote] = useState(pending?.note ?? '');
  const [published, setPublished] = useState(false);
  const [landed, setLanded] = useState<CloudArtifactVersion>();
  const action = useAction();
  const destination = useDestination(api, base?.artifactId);
  const { folders, latest } = destination.value ?? {};
  const archived = latest?.artifact.archived ?? false;
  const conflict = !pending && base && latest && base.version !== latest.version.version ? latest : undefined;
  const bundle = pending?.bundle ?? { title: draft.title, entrypoint: draft.entrypoint, files: draft.files };

  async function finish(version: CloudArtifactVersion) {
    setLanded(version);
    rememberAttempt(api, attemptKey);
    await onPublished(version);
    setPublished(true);
  }

  function publish() {
    if (published || (!pending && (!destination.value || archived))) return;
    void action.run(async () => {
      if (landed) return finish(landed);
      if (!pending) await beforePublish?.();
      const request =
        pending ?? buildRequest(bundle, folder, note, base, latest?.version.version ?? 0, Boolean(conflict));
      setPending(request);
      const result = await submit(api, attemptKey, request);
      if (result.version) return finish(result.version);
      setPending(undefined);
      if (result.error instanceof CloudError && ['version_conflict', 'artifact_archived'].includes(result.error.code)) {
        destination.refresh();
        return;
      }
      throw result.error;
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
  };
}
