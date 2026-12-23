import { expect, it } from 'vitest';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { JAMES, makeShare, MEMBERS, OLIVIA } from '../../shared-sessions/__tests__/fixtures';
import { projectActivity } from '../page/activity';

const project: CloudProject = {
  id: 'proj-northwind',
  name: 'Northwind',
  role: 'member',
  membershipId: OLIVIA.membershipId,
  coordinatorName: null,
  coordinatorRevision: 0,
};

it('says which session a teammate shared, newest first, and leaves out the person’s own', () => {
  const shares = [
    makeShare({ id: 'old', createdAt: '2026-12-17T12:00:00Z' }),
    makeShare({ id: 'new', title: 'Pricing copy' }),
    makeShare({ id: 'own', ownerId: OLIVIA.membershipId, title: 'My notes' }),
  ];
  const activity = projectActivity({ sessions: [], project, sharing: { shares, members: MEMBERS } });
  expect(activity.map(({ who, did, what }) => [who, did, what].join(' '))).toEqual([
    `${JAMES.name} shared Pricing copy`,
    `${JAMES.name} shared a session`,
  ]);
  expect(activity[0]!.opens).toEqual({ kind: 'share', share: shares[1] });
});
