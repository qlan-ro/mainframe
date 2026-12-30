import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { jamesMember, oliviaMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { followEndedTrust } from '../ended-trust';
import { clearKnownCloud, forgetProject, rememberMembers, rememberProjects } from '../known';

const relay = vi.hoisted(() => ({ trusted: vi.fn(), distrust: vi.fn() }));
vi.mock('../relay-device', () => ({ relayDevice: relay }));

const olivia = { userId: oliviaMember.id, membershipId: oliviaMember.membershipId, publicKey: 'laptop' };
const other = { ...olivia, membershipId: 'mem-elsewhere' };
let stop: () => void;

beforeEach(() => {
  relay.trusted.mockReset().mockResolvedValue([olivia, other]);
  relay.distrust.mockReset().mockResolvedValue({ removed: true });
  rememberProjects(jamesMember, [ownerProject]);
  rememberMembers(ownerProject.membershipId, [jamesMember, oliviaMember]);
  stop = followEndedTrust();
});
afterEach(() => {
  stop();
  clearKnownCloud();
});

const settled = () => new Promise((resolve) => setTimeout(resolve));

it.each<[string, () => void]>([
  ['the person deleted or left the project', () => forgetProject(ownerProject.membershipId, 'deleted')],
  ['the project is gone from Cloud’s list', () => rememberProjects(jamesMember, [])],
  ['the member left', () => rememberMembers(ownerProject.membershipId, [jamesMember])],
])('drops the trust of an ended membership when %s', async (_, end) => {
  end();
  await settled();
  expect(relay.distrust.mock.calls).toEqual([[olivia]]);
});

it.each<[string, () => void]>([
  ['on sign-out', clearKnownCloud],
  ['when another account signs in', () => rememberProjects({ ...jamesMember, id: 'somebody' }, [])],
  [
    'when the person’s own membership was replaced and nobody read the members yet',
    () => rememberProjects(jamesMember, [{ ...ownerProject, membershipId: 'mem-new' }]),
  ],
])('keeps trust %s', async (_, change) => {
  change();
  await settled();
  expect(relay.distrust).not.toHaveBeenCalled();
});
