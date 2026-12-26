import type { CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { getHost } from '@/lib/host';
import { exclusively } from '../cloud/session-store';
import { nameInvitation } from './invitation-names';

type Entry = { id: string; link: string; saved: number; expires: number };

// The host keys its OS keychain by origin. Reserved .invalid names keep invitations separate from login sessions.
async function invitationKey(project: CloudProject) {
  const scope = [import.meta.env.VITE_MAINFRAME_CLOUD_URL, project.id, project.membershipId];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(scope)));
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return 'https://' + hex.slice(0, 48) + '.invitations.invalid';
}

function update(project: CloudProject, edit: (entries: Entry[]) => Entry[]) {
  return exclusively(async () => {
    const key = await invitationKey(project);
    const vault = getHost().cloudSession;
    const raw = await vault.get(key);
    const entries: Entry[] = raw ? JSON.parse(raw) : [];
    const next = edit(entries);
    if (next.length && JSON.stringify(next) !== raw) await vault.set(key, JSON.stringify(next));
    if (!next.length && raw) await vault.delete(key);
    return new Map(next.map(({ id, link }) => [id, link]));
  });
}

export function retainInvitation(project: CloudProject, invitation: CloudInvitation & { link: string }) {
  const { id, link, expiresAt } = invitation;
  const entry = { id, link, saved: Date.now(), expires: Date.parse(expiresAt) };
  return update(project, (entries) => [entry, ...entries.filter((item) => item.id !== id)]).catch(() => null);
}

export function pendingCopies(project: CloudProject, pending: CloudInvitation[], requested: number) {
  const ids = new Set(pending.map(({ id }) => id));
  return update(project, (entries) =>
    entries.filter(({ id, saved, expires }) => {
      if (expires > Date.now() && (saved >= requested || ids.has(id))) return true;
      nameInvitation(project.membershipId, id, '');
      return false;
    }),
  ).catch(() => new Map<string, string>());
}
