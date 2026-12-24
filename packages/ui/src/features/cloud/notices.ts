/**
 * What teammates shared with this person since Cloud was last asked, and the
 * projects they lost, until they open or dismiss each one. Cloud hands a notice
 * out once, so what arrives is kept on this device beside the cursor.
 */
import { create } from 'zustand';
import type { CloudNotice, CloudWorkspaceUpdate } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';

/** Access to a project ended. Cloud sends no notice for it: the project is just gone from its answer. */
export interface EndedNotice {
  kind: 'ended';
  id: string;
  itemId: string;
  projectName: string;
  createdAt: string;
}
export type Notice = CloudNotice | EndedNotice;

interface Saved {
  /** The last one Cloud handed out. Absent until the first answer, which brings no backlog. */
  cursor?: number;
  notices: Notice[];
}

const PREFIX = 'mf:cloud-notices:';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const NONE: Notice[] = [];

const useNotices = create<{ byProfile: Record<string, Saved> }>(() => ({ byProfile: {} }));

function read(profileId: string): Saved {
  try {
    const value = JSON.parse(localStorage.getItem(PREFIX + profileId) ?? '{}') as Partial<Saved>;
    const kept = (value.notices ?? []).filter(({ createdAt }) => Date.now() - Date.parse(createdAt) < KEPT_MS);
    return { cursor: value.cursor, notices: kept };
  } catch {
    return { notices: [] };
  }
}

function write(profileId: string, saved: Saved) {
  useNotices.setState(({ byProfile }) => ({ byProfile: { ...byProfile, [profileId]: saved } }));
  try {
    localStorage.setItem(PREFIX + profileId, JSON.stringify(saved));
  } catch (error) {
    console.warn('[cloud/notices] could not keep the notices', error);
  }
}

const same = (a: Pick<Notice, 'kind' | 'itemId'>, b: Pick<Notice, 'kind' | 'itemId'>) =>
  a.kind === b.kind && a.itemId === b.itemId;

function add(before: readonly Notice[], arrived: readonly Notice[]) {
  return [...before.filter((old) => !arrived.some((next) => same(old, next))), ...arrived];
}

/** Read from storage each time, because another window may have moved it. */
export const noticesCursor = (profileId: string) => read(profileId).cursor;

export function receiveNotices(profileId: string, update: CloudWorkspaceUpdate) {
  const saved = read(profileId);
  // An offered chat is listed by the offer itself, which knows whether it still waits.
  const arrived = update.unchanged ? [] : (update.notices ?? []).filter(({ kind }) => kind !== 'chat');
  const loaded = profileId in useNotices.getState().byProfile;
  if (loaded && !arrived.length && saved.cursor === update.noticesCursor) return;
  write(profileId, { cursor: update.noticesCursor, notices: add(saved.notices, arrived) });
}

export function noteLostAccess(profileId: string, projects: readonly { id: string; name: string }[]) {
  if (!projects.length) return;
  const saved = read(profileId);
  const createdAt = new Date().toISOString();
  const ended = projects.map(({ id, name }): EndedNotice => ({
    kind: 'ended',
    id: `ended:${id}`,
    itemId: id,
    projectName: name,
    createdAt,
  }));
  write(profileId, { ...saved, notices: add(saved.notices, ended) });
}

/** The person opened it or doesn't want to see it again. */
export function markNoticeRead(profileId: string, notice: Pick<Notice, 'kind' | 'itemId'>) {
  const saved = read(profileId);
  if (!saved.notices.some((old) => same(old, notice))) return;
  write(profileId, { ...saved, notices: saved.notices.filter((old) => !same(old, notice)) });
}

/** On sign-out: names go, and the cursor stays so the next sign-in brings no backlog. */
export function forgetNotices(profileId: string) {
  const { cursor } = read(profileId);
  write(profileId, { cursor, notices: [] });
}

/** Takes over what another window wrote. */
export function followNotices() {
  const changed = ({ key }: StorageEvent) => {
    if (!key?.startsWith(PREFIX)) return;
    const profileId = key.slice(PREFIX.length);
    useNotices.setState(({ byProfile }) => ({ byProfile: { ...byProfile, [profileId]: read(profileId) } }));
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export function useSavedNotices(profileId: string | undefined): readonly Notice[] {
  return useNotices(({ byProfile }) => (profileId === undefined ? undefined : byProfile[profileId]?.notices)) ?? NONE;
}
