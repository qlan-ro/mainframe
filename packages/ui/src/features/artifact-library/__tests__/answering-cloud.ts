import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { snapshot } from '../../published-artifacts/__tests__/fixtures';

/** Cloud as it treats request IDs: the same request again gets the version it made, other content under it is refused. */
export function answeringCloud(project: { id: string; membershipId: string }) {
  const made = new Map<string, { body: string; version: number }>();
  let lost: 'on the way there' | 'on the way back' | undefined;
  const answer = async (request: CloudRequest) => {
    if (request.path.endsWith('artifact-folders')) return { status: 200, body: { data: [] } };
    if (request.method === 'GET') return { status: 200, body: { data: snapshot(4) } };
    if (lost === 'on the way there') throw new Error('Connection lost');
    const { requestId } = request.body as { requestId: string };
    const body = JSON.stringify(request.body);
    const earlier = made.get(requestId);
    if (earlier && earlier.body !== body)
      return { status: 409, body: { code: 'request_id_reused', error: 'That request ID was already used.' } };
    if (!earlier) made.set(requestId, { body, version: made.size + 1 });
    if (lost) throw new Error('Connection lost');
    return { status: 201, body: { data: snapshot(1).version } };
  };
  const account = { profile: { id: 'person' }, signal: new AbortController().signal };
  return {
    access: (create = createCloudArtifactsApi) =>
      ({ account, project, issues: [], api: create(answer, project.id) }) as never,
    published: () => [...made.values()].map(({ body }) => (JSON.parse(body) as { bundle: ArtifactDraft }).bundle.files),
    lose: (where: typeof lost) => void (lost = where),
  };
}
