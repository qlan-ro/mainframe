import { findInvitationLink, setInvitationLink } from '../lib/cloud/invitation';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (!/^mainframe:\/\/invite\b/i.test(path)) return path;
  setInvitationLink(findInvitationLink(path));
  return '/invite';
}
