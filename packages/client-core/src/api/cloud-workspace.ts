import { cloudRequester, type CloudTransport, type CloudWorkspace } from './cloud';

/** Something a teammate shared with this person or offered them. It carries no title. */
export type CloudNotice = {
  id: number;
  /** `chat` is a hand-off offer. */
  kind: 'session' | 'artifact' | 'chat';
  projectId: string;
  /** The share, artifact or offer to open. */
  itemId: string;
  from: { membershipId: string; name: string };
  createdAt: string;
};
/** What this device already has. Keep `noticesCursor` per account, and `revision` only beside its snapshot. */
export type CloudWorkspaceKnown = { revision?: string; since?: number };
export type CloudWorkspaceUpdate = {
  revision: string;
  noticesCursor: number;
  /** Per project ID. One changes with the project's members, shares, artifacts, reviews, bots or hand-offs. */
  projectRevisions?: Record<string, string>;
} & ({ unchanged: true } | (CloudWorkspace & { unchanged?: never; notices: CloudNotice[] }));

function workspacePath({ revision, since }: CloudWorkspaceKnown) {
  const query = [
    ...(revision === undefined ? [] : [`revision=${encodeURIComponent(revision)}`]),
    ...(since === undefined ? [] : [`since=${since}`]),
  ];
  return query.length ? `/v1/workspace?${query.join('&')}` : '/v1/workspace';
}

export function createCloudWorkspaceApi(transport: CloudTransport) {
  const request = cloudRequester(transport);
  return {
    /** The workspace with what is new after `since`, or only `unchanged` when `revision` is still current. */
    update: (known: CloudWorkspaceKnown = {}) => request<CloudWorkspaceUpdate>(workspacePath(known)),
  };
}
