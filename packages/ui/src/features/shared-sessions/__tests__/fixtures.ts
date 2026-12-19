import { vi } from 'vitest';
import type { CloudMember, CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  createCloudSharesApi,
  type CloudShare,
  type CloudShareDetail,
  type CloudSharesApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { SharedFrame, SharedSessionPort, SharedStreamEvent } from '../types';

export const JAMES: CloudMember = {
  id: 'acc-james',
  membershipId: 'mem-james',
  email: 'james@northwind.test',
  name: 'James',
  role: 'owner',
};

export const OLIVIA: CloudMember = {
  id: 'acc-olivia',
  membershipId: 'mem-olivia',
  email: 'olivia@northwind.test',
  name: 'Olivia',
  role: 'member',
};

export const SAM: CloudMember = {
  id: 'acc-sam',
  membershipId: 'mem-sam',
  email: 'sam@northwind.test',
  name: 'Sam',
  role: 'member',
};

export const MEMBERS: CloudMember[] = [JAMES, OLIVIA, SAM];

export function makeShare(overrides: Partial<CloudShare> = {}): CloudShare {
  return {
    id: 'share-1',
    projectId: 'proj-northwind',
    sourceId: 'branch_123456789012345678901',
    ownerId: JAMES.membershipId,
    revision: 1,
    audience: 'selected',
    membershipIds: [OLIVIA.membershipId],
    createdAt: '2026-12-18T12:00:00.000Z',
    ...overrides,
  };
}

export function makeDetail(overrides: Partial<CloudShareDetail> = {}): CloudShareDetail {
  return {
    ...makeShare(overrides),
    viewerMembershipId: OLIVIA.membershipId,
    ...overrides,
  };
}

export function makeFrame(overrides: Partial<SharedFrame> = {}): SharedFrame {
  return {
    title: 'Launch copy',
    revision: 'rev-1',
    rows: [
      { id: 'r1', role: 'user', text: 'Draft three headlines using /Users/james/notes.md', complete: true },
      { id: 'r2', role: 'tool', text: 'read_file https://internal.example/doc -> "Spring launch"', complete: true },
      { id: 'r3', role: 'assistant', text: '1. Launch faster.\n2. Ship with clarity.', complete: true },
    ],
    ...overrides,
  };
}

export interface ApiDoubleOptions {
  members?: CloudMember[];
  shares?: CloudShare[];
  detailById?: Record<string, CloudShareDetail>;
  listError?: { status: number; code: string; error: string };
  getError?: { status: number; code: string; error: string };
  revokeError?: { status: number; code: string; error: string };
}

export function createSharesApiDouble(options: ApiDoubleOptions = {}): {
  api: CloudSharesApi;
  requests: CloudRequest[];
  shares: CloudShare[];
} {
  const requests: CloudRequest[] = [];
  const shares = [...(options.shares ?? [makeShare()])];
  const members = options.members ?? MEMBERS;
  const detailById = options.detailById ?? {};

  const api = createCloudSharesApi(async (request) => {
    requests.push(request);
    if (request.path.endsWith('/members')) {
      return { status: 200, body: { data: members } };
    }
    if (request.method === 'GET' && request.path.endsWith('/shares')) {
      if (options.listError) return { status: options.listError.status, body: options.listError };
      return { status: 200, body: { data: [...shares] } };
    }
    if (request.method === 'GET' && request.path.includes('/shares/')) {
      if (options.getError) return { status: options.getError.status, body: options.getError };
      const id = decodeURIComponent(request.path.split('/shares/')[1] ?? '');
      const detail = detailById[id] ?? shares.find((s) => s.id === id);
      if (!detail) return { status: 404, body: { code: 'not_found', error: 'Not found.' } };
      return {
        status: 200,
        body: { data: 'viewerMembershipId' in detail ? detail : makeDetail(detail) },
      };
    }
    if (request.method === 'DELETE' && request.path.includes('/shares/')) {
      if (options.revokeError) return { status: options.revokeError.status, body: options.revokeError };
      const id = decodeURIComponent(request.path.split('/shares/')[1] ?? '');
      const idx = shares.findIndex((s) => s.id === id);
      if (idx >= 0) shares.splice(idx, 1);
      return { status: 200, body: { data: null } };
    }
    return { status: 404, body: { code: 'not_found', error: 'Unexpected request.' } };
  }, 'proj-northwind');

  return { api, requests, shares };
}

export function createPortDouble(initialFrame: SharedFrame = makeFrame()) {
  let subscriber: ((event: SharedStreamEvent) => void) | null = null;
  const unsubscribe = vi.fn(() => {
    subscriber = null;
  });

  const preview = vi.fn<SharedSessionPort['preview']>(async () => initialFrame);
  const share = vi.fn<SharedSessionPort['share']>(async (_chatId, _rev, audience) =>
    makeShare(audience.audience === 'project' ? { audience: 'project', membershipIds: undefined } : audience),
  );
  const subscribe = vi.fn<SharedSessionPort['subscribe']>((_detail, receive) => {
    subscriber = receive;
    return unsubscribe;
  });
  const fork = vi.fn<SharedSessionPort['fork']>(async () => undefined);

  return {
    port: { preview, share, subscribe, fork } satisfies SharedSessionPort,
    preview,
    share,
    subscribe,
    fork,
    unsubscribe,
    push(event: SharedStreamEvent) {
      subscriber?.(event);
    },
  };
}
