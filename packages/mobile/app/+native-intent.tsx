import { parseArtifactLink } from '@qlan-ro/mainframe-client-core/api/artifact-link';
import { findInvitationLink, setInvitationLink } from '../lib/cloud/invitation';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (parseArtifactLink(path)) return `/artifact?link=${encodeURIComponent(path)}`;
  if (!/^mainframe:\/\/invite\b/i.test(path)) return path;
  setInvitationLink(findInvitationLink(path));
  return '/invite';
}
