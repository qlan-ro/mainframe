import { cloudRequester, type CloudTransport } from './cloud';

export type CloudArtifactFolder = { id: string; projectId: string; name: string };
export type CloudArtifactBundle = {
  title: string;
  entrypoint: string;
  files: { path: string; contentBase64: string }[];
};
export type CloudArtifact = {
  id: string;
  projectId: string;
  title: string;
  folderId: string | null;
  archived: boolean;
  latestVersion: number;
  authorId: string;
  publishedAt: string;
};
type VersionRef = { artifactId: string; version: number };
type Contribution = VersionRef & { authorId: string; createdAt: string };
export type CloudArtifactVersion = Contribution & { note: string; overwrite: boolean };
export type CloudArtifactReview = Contribution & {
  id: string;
  reviewerId: string;
  note: string;
  reviewedAt: string | null;
};
export type CloudArtifactComment = Contribution & {
  id: string;
  body: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
};
export type CloudArtifactSnapshot = {
  artifact: CloudArtifact;
  version: CloudArtifactVersion;
  bundle: CloudArtifactBundle;
  issueIds: string[];
  comments: CloudArtifactComment[];
  /** Versions before this one that have comments, newest first. An older Cloud leaves it out. */
  earlierComments?: { version: number; count: number }[];
  reviews: CloudArtifactReview[];
};

export type CloudPublication = {
  confirmed: true;
  bundle: CloudArtifactBundle;
  requestId: string;
  note?: string;
} & (
  | { expectedVersion: 0; folderId?: string | null; artifactId?: never; overwrite?: never }
  | { artifactId: string; expectedVersion: number; overwrite?: boolean; folderId?: never }
);

type Search = { q?: string; folderId?: string; archived?: boolean };
type Edit = Partial<Pick<CloudArtifact, 'title' | 'folderId' | 'archived'>>;
type ReviewRequest = { reviewerId: string; requestId: string; note?: string };

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

function search({ q, folderId, archived }: Search) {
  const params = [];
  if (q) params.push(`q=${encodeURIComponent(q)}`);
  if (folderId) params.push(`folderId=${encodeURIComponent(folderId)}`);
  if (archived) params.push('archived=true');
  return params.length ? `?${params.join('&')}` : '';
}

function publication(input: CloudPublication) {
  if (input.confirmed !== true) throw new Error('Confirm publication before sending this artifact.');
  const { bundle, requestId, note, artifactId, folderId, expectedVersion, overwrite } = input;
  const { title, entrypoint, files } = bundle;
  return {
    requestId,
    note,
    artifactId,
    folderId,
    expectedVersion,
    overwrite,
    bundle: { title, entrypoint, files: files.map(({ path, contentBase64 }) => ({ path, contentBase64 })) },
  };
}

export function createCloudArtifactsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const project = `/v1/projects/${key(projectId)}`;
  const library = `${project}/artifacts`;
  const folders = `${project}/artifact-folders`;
  const artifact = (id: string) => `${library}/${key(id)}`;
  const fixed = ({ artifactId, version }: VersionRef) => {
    if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid artifact version.');
    return `${artifact(artifactId)}/versions/${version}`;
  };
  return {
    folders: () => request<CloudArtifactFolder[]>(folders),
    createFolder: (name: string) => request<CloudArtifactFolder>(folders, 'POST', { name }),
    list: (query: Search = {}) => request<CloudArtifact[]>(library + search(query)),
    publish: (input: CloudPublication) => request<CloudArtifactVersion>(library, 'POST', publication(input)),
    update: (id: string, { title, folderId, archived }: Edit) =>
      request<CloudArtifact>(artifact(id), 'PATCH', { title, folderId, archived }),
    latest: (id: string) => request<CloudArtifactSnapshot>(artifact(id)),
    history: (id: string) => request<CloudArtifactVersion[]>(`${artifact(id)}/versions`),
    version: (ref: VersionRef) => request<CloudArtifactSnapshot>(fixed(ref)),
    linked: (issueId: string) => request<CloudArtifactVersion[]>(`${library}/linked/${key(issueId)}`),
    link: (ref: VersionRef, issueId: string) =>
      request<{ issueId: string }>(`${fixed(ref)}/issues`, 'POST', { issueId }),
    comment: (ref: VersionRef, body: string, requestId: string) =>
      request<CloudArtifactComment>(`${fixed(ref)}/comments`, 'POST', { body, requestId }),
    resolve: (ref: VersionRef, id: string) =>
      request<CloudArtifactComment>(`${fixed(ref)}/comments/${key(id)}/resolve`, 'POST'),
    reopen: (ref: VersionRef, id: string) =>
      request<CloudArtifactComment>(`${fixed(ref)}/comments/${key(id)}/reopen`, 'POST'),
    reviews: () => request<CloudArtifactReview[]>(`${library}/reviews`),
    requestReview: (ref: VersionRef, { reviewerId, requestId, note }: ReviewRequest) =>
      request<CloudArtifactReview>(`${fixed(ref)}/reviews`, 'POST', { reviewerId, requestId, note }),
    markReviewed: (ref: VersionRef, id: string) =>
      request<CloudArtifactReview>(`${fixed(ref)}/reviews/${key(id)}/complete`, 'POST'),
  };
}

export type CloudArtifactsApi = ReturnType<typeof createCloudArtifactsApi>;
