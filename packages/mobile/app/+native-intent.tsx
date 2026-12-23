import { findInvitationLink, setInvitationLink } from '../lib/cloud/invitation';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const link = findInvitationLink(path);
  if (!link) return path;
  setInvitationLink(link);
  return '/invite';
}
