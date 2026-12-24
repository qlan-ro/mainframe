import { create } from 'zustand';
import type { CloudMember, CloudProfile, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';

/**
 * The projects and members this device last saw, kept for reading while Cloud can't be reached.
 * It never grants access: `projectAccess` and `useSharedWork` read only a live answer.
 */
export type KnownMember = Pick<CloudMember, 'id' | 'name' | 'membershipId' | 'role'>;
export type SavedMembers = { list: KnownMember[]; savedAt: string };
export type KnownCloud = {
  profile: Pick<CloudProfile, 'id' | 'name'>;
  projects: CloudProject[];
  savedAt: string;
  /** By the viewer's own membership, so a member who is invited again starts empty. */
  members: Record<string, SavedMembers>;
};

export const KNOWN_KEY = 'mf:cloud-known';

function valid(value: Partial<KnownCloud> | null): value is KnownCloud {
  return (
    typeof value?.profile?.id === 'string' &&
    typeof value.savedAt === 'string' &&
    Array.isArray(value.projects) &&
    !!value.members &&
    Object.values(value.members).every((entry) => Array.isArray(entry?.list))
  );
}

function read(): KnownCloud | null {
  try {
    const value = JSON.parse(localStorage.getItem(KNOWN_KEY) ?? 'null') as Partial<KnownCloud> | null;
    return valid(value) ? value : null;
  } catch {
    return null;
  }
}

export const useKnownCloud = create<{ known: KnownCloud | null }>(() => ({ known: read() }));

/** Takes over what another window wrote. */
export function reloadKnownCloud() {
  useKnownCloud.setState({ known: read() });
}

function write(known: KnownCloud | null) {
  useKnownCloud.setState({ known });
  try {
    if (known) localStorage.setItem(KNOWN_KEY, JSON.stringify(known));
    else localStorage.removeItem(KNOWN_KEY);
  } catch (error) {
    console.warn('[cloud/known] could not update the saved copy', error);
  }
}

/** Saves the current projects and returns the ones this account could open before and can't any more. */
export function rememberProjects({ id, name }: CloudProfile, projects: CloudProject[]): CloudProject[] {
  const { known } = useKnownCloud.getState();
  const before = known?.profile.id === id ? known : null;
  const current = new Set(projects.map((p) => p.membershipId));
  const members = Object.fromEntries(Object.entries(before?.members ?? {}).filter(([key]) => current.has(key)));
  write({ profile: { id, name }, projects, members, savedAt: new Date().toISOString() });
  return before?.projects.filter((old) => !projects.some((p) => p.id === old.id)) ?? [];
}

export function rememberProject(project: CloudProject) {
  const { known } = useKnownCloud.getState();
  if (known) write({ ...known, projects: [...known.projects.filter((p) => p.id !== project.id), project] });
}

export function rememberMembers(membershipId: string, members: readonly KnownMember[]) {
  const { known } = useKnownCloud.getState();
  if (!known?.projects.some((p) => p.membershipId === membershipId)) return;
  const list = members.map(({ id, name, membershipId, role }) => ({ id, name, membershipId, role }));
  write({ ...known, members: { ...known.members, [membershipId]: { list, savedAt: new Date().toISOString() } } });
}

export type Ended = 'left' | 'deleted';
const endedKey = (membershipId: string) => 'mf:project-ended:' + membershipId;

/** How the person ended this membership themselves, if they did. */
export function howItEnded(membershipId: string): Ended | undefined {
  const how = localStorage.getItem(endedKey(membershipId));
  return how === 'left' || how === 'deleted' ? how : undefined;
}

/** For a project the person left or deleted, so its absence isn't reported as lost access. */
export function forgetProject(membershipId: string, how: Ended) {
  try {
    localStorage.setItem(endedKey(membershipId), how);
  } catch (error) {
    console.warn('[cloud/known] could not note how the project ended', error);
  }
  const { known } = useKnownCloud.getState();
  if (!known) return;
  const members = Object.fromEntries(Object.entries(known.members).filter(([key]) => key !== membershipId));
  write({ ...known, members, projects: known.projects.filter((p) => p.membershipId !== membershipId) });
}

export function forgetOtherAccounts(profileId: string) {
  if (useKnownCloud.getState().known?.profile.id !== profileId) clearKnownCloud();
}

export function clearKnownCloud() {
  write(null);
}
