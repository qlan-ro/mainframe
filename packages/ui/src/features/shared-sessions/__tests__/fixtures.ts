import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare, CloudShareDetail } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { SharedFrame } from '../types';

function member(name: string, role: CloudMember['role'] = 'member'): CloudMember {
  const id = name.toLowerCase();
  return { id: `acc-${id}`, membershipId: `mem-${id}`, email: `${id}@northwind.test`, name, role };
}

export const JAMES = member('James', 'owner');
export const OLIVIA = member('Olivia');
export const SAM = member('Sam');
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
  return { ...makeShare(overrides), viewerMembershipId: OLIVIA.membershipId, ...overrides };
}

export function makeFrame(overrides: Partial<SharedFrame> = {}): SharedFrame {
  return {
    title: 'Launch copy',
    revision: 'rev-1',
    rows: [
      { id: 'r1', role: 'user', text: 'Draft three headlines using notes.md', complete: true },
      { id: 'r2', role: 'tool', text: 'read_file\n"Spring launch"', complete: true },
      { id: 'r3', role: 'assistant', text: '1. Launch faster.\n2. Ship with clarity.', complete: true },
    ],
    ...overrides,
  };
}
