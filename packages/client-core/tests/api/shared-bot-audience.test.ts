import { expect, it } from 'vitest';
import type { CloudMember } from '../../src/api/cloud';
import type { CloudWorker } from '../../src/api/cloud-workers';
import { audienceText } from '../../src/api/shared-bot-audience';

const members = [
  { membershipId: 'm1', name: 'James', role: 'owner' },
  { membershipId: 'm2', name: 'Olivia', role: 'member' },
  { membershipId: 'm3', name: 'Mia', role: 'member' },
] as CloudMember[];
const worker = { id: 'w', name: 'Studio', projectWide: false, grantedMembershipIds: ['m2'] } as CloudWorker;

it.each([
  [
    'the worker’s members and the owner',
    { audience: 'project' },
    worker,
    'Everyone with access to Studio: James and Olivia',
  ],
  [
    'everyone on a project-wide worker',
    { audience: 'project' },
    { ...worker, projectWide: true },
    'Everyone with access to Studio: James, Olivia and Mia',
  ],
  ['only the people chosen for the bot', { audience: 'selected', membershipIds: ['m3'] }, worker, 'James and Mia'],
] as const)('names %s', (_what, bot, on, text) => {
  expect(audienceText({ members, workers: [on] }, { workerId: 'w', ...bot } as never)).toBe(text);
});

it('says who it is for before anyone is known', () => {
  expect(audienceText({ members: [], workers: [] }, { workerId: 'w', audience: 'selected', membershipIds: [] })).toBe(
    'The people the owner chose',
  );
});
