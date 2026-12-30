/**
 * A publish that was sent and never answered. Cloud may have it, so trying again keeps its request ID: Cloud
 * answers the same request with the version it made, and refuses the ID for any other content.
 */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type {
  CloudArtifactsApi,
  CloudArtifactVersion,
  CloudPublication,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { scopedRecord, type RecordScope } from './scoped-record';

/** Without the files: they can be large, and the draft has them. */
type Destination = Omit<CloudPublication, 'bundle'> & { bundle?: undefined };
export type Attempt = { revision: number; destination: Destination };
export type Landed = { version: CloudArtifactVersion; revision: number };

const { save, read, clear } = scopedRecord<Attempt>(
  'mainframe:publication-attempt:',
  ({ revision, destination }) =>
    typeof revision === 'number' &&
    typeof destination?.requestId === 'string' &&
    typeof destination.expectedVersion === 'number',
);
export { read as readAttempt };

/** Everything sent under a request ID in this run. The stored record leaves the files out. */
type Sent = { revision: number; request: CloudPublication };
const sent = new Map<string, Sent[]>();

export const bundleOf = ({ title, entrypoint, files }: ArtifactDraft): CloudPublication['bundle'] => ({
  title,
  entrypoint,
  files,
});

/** The unanswered request again, when it was for this very draft and destination. */
export function sameRequest(attempt: Attempt | undefined, draft: ArtifactDraft, artifactId: string | undefined) {
  if (attempt?.revision !== draft.revision || attempt.destination.artifactId !== artifactId) return undefined;
  return { ...attempt.destination, bundle: bundleOf(draft) } as CloudPublication;
}

function isRefusal(error: unknown): error is CloudError {
  return error instanceof CloudError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
}

const isReused = (error: unknown) => isRefusal(error) && error.code === 'request_id_reused';

/** The version Cloud made of an earlier request with this ID, found by sending that request again. */
async function findLanded(api: CloudArtifactsApi, earlier: Sent[]): Promise<Landed | undefined> {
  for (const { revision, request } of earlier) {
    try {
      return { version: await api.publish(request), revision };
    } catch (error) {
      if (!isReused(error)) throw error;
    }
  }
  return undefined;
}

const alreadyPublished = ({ status, code }: CloudError) =>
  new CloudError(
    status,
    code,
    'An earlier version of this draft is already published, so nothing was sent. Look for it in the project’s artifacts. Publishing again adds a second artifact.',
  );

/** Throws while Cloud’s answer is missing, and keeps the attempt. Anything Cloud does answer ends it. */
export async function sendAttempt(
  api: CloudArtifactsApi,
  scope: RecordScope,
  revision: number,
  request: CloudPublication,
): Promise<{ landed: Landed } | { refusal: CloudError }> {
  const { requestId } = request;
  const earlier = (sent.get(requestId) ?? []).filter((one) => one.revision !== revision);
  sent.set(requestId, [...earlier, { revision, request }]);
  save(scope, { revision, destination: { ...request, bundle: undefined } });
  function end<T>(answer: T): T {
    sent.delete(requestId);
    clear(scope);
    return answer;
  }
  try {
    return end({ landed: { version: await api.publish(request), revision } });
  } catch (error) {
    if (!isRefusal(error)) throw error;
    if (!isReused(error)) return end({ refusal: error });
    const landed = await findLanded(api, earlier);
    return end(landed ? { landed } : { refusal: alreadyPublished(error) });
  }
}
